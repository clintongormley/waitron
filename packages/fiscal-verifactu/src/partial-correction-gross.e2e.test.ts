import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { recordCorrection, recordSale, type RecordSaleLine } from "@waitron/core";
import { invoiceSeries, newId, nowIso, saleLines, sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import {
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  deviceOrigin,
  stringToCents,
  seriesId as brandSeriesId,
  type DeviceId,
  type NodeId,
  type SaleId,
  type SeriesId,
} from "@waitron/shared";
import { computeHuella, validate } from "@waitron/verifactu";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";

/**
 * A partial correction stores the VAT split it is handed. "Por diferencias" it files that split;
 * a restatement ("S") files the receipt's figures with it applied. The library's `validate` skips
 * the VAT formula for a record by differences, so the cents are asserted exactly here.
 */
const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

let backend: VerifactuBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;
let rectSeriesId: SeriesId;
let sessionId: string;

beforeEach(async () => {
  filedNumbers = [];
  ({ deviceId, nodeId, seriesId } = await seedTaxpayerWithSif(suite.db));
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "R", purpose: "corrective" })
    .returning({ id: invoiceSeries.id });
  rectSeriesId = brandSeriesId(series!.id);
  const rows = await seedPersons(suite.db, {
    id: newId(),
    createdAt: nowIso(),
    displayName: "Supervisor",
    pinHash: hashPin("1234"),
    role: "supervisor",
  });
  sessionId = (
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId, personId: rows[0]!.id, pin: "1234" }),
    )
  ).id;
  backend = new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
});

type Line = [vatRate: string, base: string, gross: string];

/** The numbers of the corrections `correct` filed, in order. */
let filedNumbers: string[] = [];

async function snapshot(saleId: SaleId) {
  const [sale] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
  const lines = await suite.db
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where sale_id = ${saleId}`,
  );
  return { sale: sale!, lines, registro: decodeRegistroRow(rows[0]!) };
}

/** Records an original sale, one line per entry, with the per-rate breakdown its lines carry. */
async function seedOriginal(lines: Line[]) {
  const rates = [...new Set(lines.map(([rate]) => rate))];
  const sum = (values: string[]) =>
    values.reduce((cents, value) => cents + stringToCents(value), 0);
  const totalCents = sum(lines.map(([, , gross]) => gross));
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(
      tx,
      backend,
      saleInput({
        nodeId,
        seriesId,
        total: centsToDecimal(totalCents),
        lines: lines.map(([vatRate, base, gross], index) => ({
          lineNo: index + 1,
          name: `Dish ${index + 1}`,
          descriptions: { "es-ES": `Dish ${index + 1}` },
          quantity: "1",
          unitPrice: base,
          vatRate,
          lineTotal: base,
          lineGross: gross,
        })),
        vatBreakdown: rates.map((rate) => {
          const atRate = lines.filter(([lineRate]) => lineRate === rate);
          const base = sum(atRate.map(([, lineBase]) => lineBase));
          const gross = sum(atRate.map(([, , lineGross]) => lineGross));
          return {
            rate: decimal(rate),
            base: centsToDecimal(base),
            tax: centsToDecimal(gross - base),
          };
        }),
        settlement: {
          kind: "immediate",
          tenders: [
            {
              method: "cash",
              amount: centsToDecimal(totalCents),
              tipAmount: "0",
              settledAt: steadyClock.now().instant,
            },
          ],
        },
      }),
    ),
  );
  return { saleId, before: await snapshot(saleId) };
}

/** The number `saleId` is filed under. */
async function numberOf(saleId: SaleId): Promise<string> {
  return (await snapshot(saleId)).registro.num_serie_factura;
}

/** Files one correction: `[original line index, base, gross]` per line, and its per-rate split. */
async function correct(
  original: Awaited<ReturnType<typeof seedOriginal>>,
  total: string,
  lines: [index: number, base: string, gross: string][],
  split: [rate: string, base: string, tax: string][],
) {
  const correctionLines: RecordSaleLine[] = lines.map(([index, base, gross], position) => {
    const source = original.before.lines[index]!;
    return {
      lineNo: position + 1,
      name: source.name,
      descriptions: source.descriptions,
      quantity: "-1",
      unitPrice: centsToDecimal(source.unitPrice),
      vatRate: basisPointsToDecimal(source.vatRate),
      lineTotal: base,
      lineGross: gross,
      correctsLineId: source.id,
    };
  });
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      operationDescription: "Venta en establecimiento",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: rectSeriesId,
      correctsSaleId: original.saleId,
      total,
      lines: correctionLines,
      partialVatBreakdown: split.map(([rate, base, tax]) => ({
        rate: decimal(rate),
        base: decimal(base),
        tax: decimal(tax),
      })),
      authz: { sessionId },
      clock: steadyClock,
    }),
  );
  const after = await snapshot(saleId);
  filedNumbers.push(after.registro.num_serie_factura);
  const record = fromRegistroRow(after.registro);
  expect(validate(record, { now: steadyClock.now().instant })).toEqual([]);
  expect(computeHuella(record)).toBe(after.registro.huella);
  return {
    kind: after.registro.tipo_rectificativa,
    rectifies: after.registro.facturas_rectificadas?.IDFacturaRectificada.map(
      (id) => id.NumSerieFactura,
    ),
    replaced: after.registro.importe_rectificacion,
    total: after.sale.total,
    stored: after.sale.vatBreakdown,
    filedTotal: after.registro.importe_total,
    filedVat: after.registro.cuota_total,
    filed: after.registro.desglose?.map((group) => [
      group.TipoImpositivo,
      group.BaseImponibleOimporteNoSujeto,
      group.CuotaRepercutida,
    ]),
  };
}

it("files €6.05, €6.02 and €0.03 off a €12.10 dish at the split each is given", async () => {
  const original = await seedOriginal([["21.00", "10.00", "12.10"]]);

  const first = await correct(
    original,
    "-6.05",
    [[0, "-5.00", "-6.05"]],
    [["21.00", "-5.00", "-1.05"]],
  );
  const second = await correct(
    original,
    "-6.02",
    [[0, "-4.98", "-6.02"]],
    [["21.00", "-4.98", "-1.04"]],
  );
  const third = await correct(
    original,
    "-0.03",
    [[0, "-0.02", "-0.03"]],
    [["21.00", "-0.02", "-0.01"]],
  );

  const receipt = await numberOf(original.saleId);
  // 12.10 restated as 6.05, then that restatement as 0.03; the last cents take it to zero, which
  // files by differences.
  expect(first).toEqual({
    kind: "S",
    rectifies: [receipt],
    replaced: { BaseRectificada: "10.00", CuotaRectificada: "2.10" },
    total: -605,
    stored: [{ rate: "21.00", base: "-5.00", tax: "-1.05" }],
    filedTotal: "6.05",
    filedVat: "1.05",
    filed: [["21.00", "5.00", "1.05"]],
  });
  expect(second).toEqual({
    kind: "S",
    rectifies: [filedNumbers[0]],
    replaced: { BaseRectificada: "5.00", CuotaRectificada: "1.05" },
    total: -602,
    stored: [{ rate: "21.00", base: "-4.98", tax: "-1.04" }],
    filedTotal: "0.03",
    filedVat: "0.01",
    filed: [["21.00", "0.02", "0.01"]],
  });
  expect(third).toEqual({
    kind: "I",
    rectifies: [filedNumbers[1]],
    replaced: null,
    total: -3,
    stored: [{ rate: "21.00", base: "-0.02", tax: "-0.01" }],
    filedTotal: "-0.03",
    filedVat: "-0.01",
    filed: [["21.00", "-0.02", "-0.01"]],
  });
  expect(await snapshot(original.saleId)).toEqual(original.before);
});

it("leaves a cent of base and a cent of VAT on ten €1.20 coffees, and files them last", async () => {
  const original = await seedOriginal(
    Array.from({ length: 10 }, (): Line => ["21.00", "0.99", "1.20"]),
  );
  expect(original.before.sale.vatBreakdown).toEqual([{ rate: "21.00", base: "9.90", tax: "2.10" }]);

  // 9.90 and 2.08 off would leave 0.00 and 0.02, which no record may state, so a cent moves to the
  // base: 9.89 and 2.09 off leave 0.01 and 0.01.
  const most = await correct(
    original,
    "-11.98",
    Array.from({ length: 10 }, (_, index) => [
      index,
      index < 9 ? "-0.99" : "-0.98",
      index < 8 ? "-1.20" : "-1.19",
    ]),
    [["21.00", "-9.89", "-2.09"]],
  );
  const last = await correct(
    original,
    "-0.02",
    [
      [8, "0.00", "-0.01"],
      [9, "-0.01", "-0.01"],
    ],
    [["21.00", "-0.01", "-0.01"]],
  );

  const receipt = await numberOf(original.saleId);
  expect(most).toEqual({
    kind: "S",
    rectifies: [receipt],
    replaced: { BaseRectificada: "9.90", CuotaRectificada: "2.10" },
    total: -1198,
    stored: [{ rate: "21.00", base: "-9.89", tax: "-2.09" }],
    filedTotal: "0.02",
    filedVat: "0.01",
    filed: [["21.00", "0.01", "0.01"]],
  });
  expect(last).toEqual({
    kind: "I",
    rectifies: [filedNumbers[0]],
    replaced: null,
    total: -2,
    stored: [{ rate: "21.00", base: "-0.01", tax: "-0.01" }],
    filedTotal: "-0.02",
    filedVat: "-0.01",
    filed: [["21.00", "-0.01", "-0.01"]],
  });
  expect(await snapshot(original.saleId)).toEqual(original.before);
});

it("keeps each original rate on a mixed two-euro reduction", async () => {
  const original = await seedOriginal([
    ["10.00", "10.00", "11.00"],
    ["21.00", "10.00", "12.10"],
  ]);

  const result = await correct(
    original,
    "-2.00",
    [
      [0, "-0.86", "-0.95"],
      [1, "-0.87", "-1.05"],
    ],
    [
      ["10.00", "-0.86", "-0.09"],
      ["21.00", "-0.87", "-0.18"],
    ],
  );

  // 23.10 restated as 21.10, each rate keeping its own share of the reduction.
  expect(result).toEqual({
    kind: "S",
    rectifies: [await numberOf(original.saleId)],
    replaced: { BaseRectificada: "20.00", CuotaRectificada: "3.10" },
    total: -200,
    stored: [
      { rate: "10.00", base: "-0.86", tax: "-0.09" },
      { rate: "21.00", base: "-0.87", tax: "-0.18" },
    ],
    filedTotal: "21.10",
    filedVat: "2.83",
    filed: [
      ["10.00", "9.14", "0.91"],
      ["21.00", "9.13", "1.92"],
    ],
  });
  expect(await snapshot(original.saleId)).toEqual(original.before);
});
