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
  thousandthsToDecimal,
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

it.each([
  ["other", "R4"],
  ["article_80", "R1"],
] as const)(
  "files a whole credit of a full invoice for reason %s as an %s by differences, to zero at both rates",
  async (reason, tipoFactura) => {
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
    expect(original.registro.tipo_factura).toBe("F1");

    const { saleId } = await withTransaction(suite.db, (tx) =>
      recordCorrection(tx, backend, {
        operationDescription: "Venta en establecimiento",
        origin: deviceOrigin(deviceId),
        nodeId,
        seriesId: fullRectSeriesId,
        correctsSaleId: originalId,
        total: centsToDecimal(-original.sale.total),
        lines: original.lines.map((line) => ({
          lineNo: line.lineNo,
          name: line.name,
          descriptions: line.descriptions,
          quantity: thousandthsToDecimal(-line.quantity),
          unitPrice: centsToDecimal(line.unitPrice),
          vatRate: basisPointsToDecimal(line.vatRate),
          lineTotal: centsToDecimal(-line.lineTotal),
          correctsLineId: line.id,
        })),
        wholeInvoice: true,
        fullInvoice: true,
        reason,
        authz: { sessionId },
        clock: steadyClock,
      }),
    );

    const credit = await snapshot(saleId);
    const record = fromRegistroRow(credit.registro);
    expect(validate(record, { now: steadyClock.now().instant })).toEqual([]);
    expect(computeHuella(record)).toBe(credit.registro.huella);
    expect({
      tipoFactura: credit.registro.tipo_factura,
      tipoRectificativa: credit.registro.tipo_rectificativa,
      importeRectificacion: credit.registro.importe_rectificacion,
      destinatarios: credit.registro.destinatarios,
      importeTotal: credit.registro.importe_total,
      cuotaTotal: credit.registro.cuota_total,
      desglose: credit.registro.desglose?.map((group) => [
        group.TipoImpositivo,
        group.BaseImponibleOimporteNoSujeto,
        group.CuotaRepercutida,
      ]),
    }).toEqual({
      tipoFactura,
      tipoRectificativa: "I",
      importeRectificacion: null,
      destinatarios: original.registro.destinatarios,
      importeTotal: "-14.41",
      cuotaTotal: "-2.31",
      desglose: [
        ["21.00", "-10.00", "-2.10"],
        ["10.00", "-2.10", "-0.21"],
      ],
    });
    expect(original.registro.destinatarios).not.toBeNull();
    expect(original.sale.total + credit.sale.total).toBe(0);
    expect({
      correctionReason: credit.sale.correctionReason,
      seriesId: credit.sale.seriesId,
      correctsSaleId: credit.sale.correctsSaleId,
    }).toEqual({
      correctionReason: reason,
      seriesId: fullRectSeriesId,
      correctsSaleId: originalId,
    });
  },
);
