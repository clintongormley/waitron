import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { recordSale } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { jobOrigin, saleId as brandSaleId } from "@waitron/shared";
import type { NodeId, SaleId, SeriesId } from "@waitron/shared";
import type { RegistroAlta } from "@waitron/verifactu";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { refusedByAeat, saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { appendToChain } from "./chain.js";
import { decodeRegistroRow, fromRegistroRow, type RegistroRow } from "./registro-row.js";

let backend: VerifactuBackend;
let nodeId: NodeId;
let seriesId: SeriesId;

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

beforeEach(async () => {
  ({ nodeId, seriesId } = await seedTaxpayerWithSif(suite.db));
  backend = new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
});

async function sell(operationDescription: string): Promise<SaleId> {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, saleInput({ nodeId, seriesId, operationDescription })),
  );
  return saleId;
}

function filedDescription(saleId: SaleId) {
  return withTransaction(suite.db, (tx) => backend.filedOperationDescription(tx, saleId));
}

/** The stored `dd-mm-yyyy` issue day at the start of that day at UTC+1, the fix's offset. */
function storedDay(value: string): Date {
  const [d, m, y] = value.split("-");
  return new Date(`${y}-${m}-${d}T00:00:00+01:00`);
}

/** AEAT refuses the sale's newest alta with 1100, and a subsanación of it is filed under
 * `description`, as the record-correction remedy files one. */
async function fixDescription(saleId: SaleId, description: string): Promise<void> {
  await refusedByAeat(suite.db, saleId, "1100");
  await withTransaction(suite.db, async (tx) => {
    const { rows } = await tx.execute<Record<string, unknown>>(sql`
      select * from verifactu_records
      where sale_id = ${saleId} and tipo_registro = 'alta'
      order by rowid desc limit 1
    `);
    const row = decodeRegistroRow<RegistroRow>(rows[0]!);
    const previous = fromRegistroRow(row) as RegistroAlta;
    await appendToChain(tx, nodeId, {
      tipo: "alta",
      saleId,
      origin: jobOrigin("operator_script"),
      entorno: "production",
      correctsRegistroId: row.id,
      input: {
        IDEmisorFactura: previous.IDFactura.IDEmisorFactura,
        NumSerieFactura: previous.IDFactura.NumSerieFactura,
        FechaExpedicionFactura: storedDay(String(previous.IDFactura.FechaExpedicionFactura)),
        NombreRazonEmisor: previous.NombreRazonEmisor,
        TipoFactura: previous.TipoFactura,
        DescripcionOperacion: description,
        Desglose: previous.Desglose,
        CuotaTotal: previous.CuotaTotal,
        ImporteTotal: previous.ImporteTotal,
        Subsanacion: "S",
        RechazoPrevio: "X",
        SistemaInformatico: previous.SistemaInformatico,
        generadoEn: new Date("2026-03-02T10:00:00+01:00"),
        offsetMinutes: 60,
      },
    });
  });
}

describe("filedOperationDescription", () => {
  it("answers the description the sale was filed with", async () => {
    const saleId = await sell("Restaurant service, terrace");
    expect(await filedDescription(saleId)).toBe("Restaurant service, terrace");
  });

  it("answers the latest description after each description fix", async () => {
    const saleId = await sell("Restaurant service, terrace");
    await fixDescription(saleId, "Restaurant service, dining room");
    expect(await filedDescription(saleId)).toBe("Restaurant service, dining room");
    await fixDescription(saleId, "Restaurant service, bar");
    expect(await filedDescription(saleId)).toBe("Restaurant service, bar");
  });

  it("answers the alta's description after the sale is voided", async () => {
    const saleId = await sell("Restaurant service, terrace");
    await withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId));
    expect(await filedDescription(saleId)).toBe("Restaurant service, terrace");
  });

  it("answers undefined for a sale with no alta", async () => {
    expect(
      await filedDescription(brandSaleId("00000000-0000-4000-8000-000000000000")),
    ).toBeUndefined();
  });
});
