import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { recordCorrection, recordSale } from "@waitron/core";
import {
  invoiceSeries,
  newId,
  nowIso,
  saleLines,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import {
  basisPointsToDecimal,
  centsToDecimal,
  deviceOrigin,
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

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

let backend: VerifactuBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let fullSeriesId: SeriesId;
let fullRectSeriesId: SeriesId;
let sessionId: string;

beforeEach(async () => {
  ({ deviceId, nodeId } = await seedTaxpayerWithSif(suite.db));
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

it("files reason other on one coffee taken off a full invoice as an R4 by substitution", async () => {
  const { saleId: originalId } = await withTransaction(suite.db, (tx) =>
    recordSale(
      tx,
      backend,
      saleInput({
        nodeId,
        seriesId: fullSeriesId,
        origin: deviceOrigin(deviceId),
        counterparty: { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" },
        recipientAddress: "2 Main Street, 28013 Madrid, Spain",
      }),
    ),
  );
  const original = await snapshot(originalId);
  const coffee = original.lines[0]!;

  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordCorrection(tx, backend, {
      operationDescription: "Venta en establecimiento",
      origin: deviceOrigin(deviceId),
      nodeId,
      seriesId: fullRectSeriesId,
      correctsSaleId: originalId,
      total: "-6.05",
      lines: [
        {
          lineNo: 1,
          name: coffee.name,
          descriptions: coffee.descriptions,
          quantity: "-1",
          unitPrice: centsToDecimal(coffee.unitPrice),
          vatRate: basisPointsToDecimal(coffee.vatRate),
          lineTotal: "-5.00",
          correctsLineId: coffee.id,
        },
      ],
      fullInvoice: true,
      reason: "other",
      authz: { sessionId },
      clock: steadyClock,
    }),
  );

  const correction = await snapshot(saleId);
  const record = fromRegistroRow(correction.registro);
  expect(validate(record, { now: steadyClock.now().instant })).toEqual([]);
  expect(computeHuella(record)).toBe(correction.registro.huella);
  expect({
    tipoFactura: correction.registro.tipo_factura,
    tipoRectificativa: correction.registro.tipo_rectificativa,
    importeRectificacion: correction.registro.importe_rectificacion,
    destinatarios: correction.registro.destinatarios,
    importeTotal: correction.registro.importe_total,
    correctionReason: correction.sale.correctionReason,
    restatesSaleId: correction.sale.restatesSaleId,
  }).toEqual({
    tipoFactura: "R4",
    tipoRectificativa: "S",
    importeRectificacion: { BaseRectificada: "12.10", CuotaRectificada: "2.31" },
    destinatarios: original.registro.destinatarios,
    importeTotal: "8.36",
    correctionReason: "other",
    restatesSaleId: originalId,
  });
});
