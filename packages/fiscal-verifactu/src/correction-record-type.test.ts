import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { recordSale } from "@waitron/core";
import { sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { Counterparty, SaleForFiscalRecord } from "@waitron/fiscal";
import { AppError, deviceOrigin, jobOrigin } from "@waitron/shared";
import type { DeviceId, NodeId, SaleId, SeriesId } from "@waitron/shared";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import { validate } from "@waitron/verifactu";
import type { RegistroAlta } from "@waitron/verifactu";
import { VerifactuBackend } from "./backend.js";
import { appendToChain } from "./chain.js";
import { correctionRecordType } from "./correction-record-type.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { saleInput, steadyClock } from "../test/write-path-fixtures.js";

let backend: VerifactuBackend;
let deviceId: DeviceId;
let nodeId: NodeId;
let seriesId: SeriesId;

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

beforeEach(async () => {
  ({ deviceId, nodeId, seriesId } = await seedTaxpayerWithSif(suite.db));
  backend = new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
});

const originalId = brandSaleId("44444444-4444-4444-8444-444444444444");
const correctiveId = brandSaleId("55555555-5555-4555-8555-555555555555");
const laterDay = new Date("2026-03-05T19:40:00+01:00");
const storedCustomer = { IDDestinatario: [{ NombreRazon: "Cliente SL", NIF: "B12345674" }] };
// A different name from the stored one, so a record built from the sale would show it.
const handedCustomer: Counterparty = {
  taxId: "B12345674",
  legalName: "Otro Nombre SL",
  countryCode: "ES",
};

/** An "S" original is a replacement unless `restatement` says it is a restatement. */
type Original = { tipoFactura: string; tipoRectificativa?: "S" | "I"; restatement?: true };

async function insertSale(
  id: SaleId,
  invoiceNumber: number,
  issuedAt: Date,
  links: Partial<typeof sales.$inferInsert> = {},
) {
  await suite.db.insert(sales).values({
    id,
    source: "device",
    deviceId,
    nodeId,
    seriesId,
    invoiceNumber,
    issuedAt: issuedAt.toISOString(),
    issuedOffsetMinutes: 60,
    total: 0,
    vatBreakdown: [],
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    fiscalBackend: "verifactu",
    fiscalState: "recorded",
    ...links,
  });
}

/**
 * How core stores an "S" original's sale: a replacement of `earlier`, or a restatement of it
 * restating its figures. Any other original links to nothing.
 */
async function linksOf(
  earlier: SaleId,
  tipoRectificativa: Original["tipoRectificativa"],
  restatement: Original["restatement"],
): Promise<Partial<typeof sales.$inferInsert>> {
  if (tipoRectificativa !== "S") return {};
  if (restatement === undefined) {
    return { correctsSaleId: earlier, replacesOriginal: true, correctionReason: "other" };
  }
  const [filed] = await suite.db
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, earlier));
  return {
    correctsSaleId: earlier,
    correctionReason: "article_80",
    restatesSaleId: earlier,
    restatedTotal: filed!.total,
    restatedVatBreakdown: filed!.vatBreakdown,
  };
}

/** An original alta of the given type, built on a filed simplified invoice's own fields. */
async function originalOf({ tipoFactura, tipoRectificativa, restatement }: Original) {
  const { saleId: earlier } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, saleInput({ nodeId, seriesId, origin: deviceOrigin(deviceId) })),
  );
  const issuedAt = new Date("2026-03-02T10:00:00+01:00");
  await insertSale(
    originalId,
    700,
    issuedAt,
    await linksOf(earlier, tipoRectificativa, restatement),
  );
  await withTransaction(suite.db, async (tx) => {
    const { rows } = await tx.execute<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${earlier}`,
    );
    const template = fromRegistroRow(decodeRegistroRow(rows[0]!)) as RegistroAlta;
    const earlierInvoice = {
      IDEmisorFactura: template.IDFactura.IDEmisorFactura,
      NumSerieFactura: template.IDFactura.NumSerieFactura,
      FechaExpedicionFactura: new Date("2026-03-01T00:00:00+01:00"),
    };
    const full = ["F1", "F3", "R1", "R4"].includes(tipoFactura);
    await appendToChain(tx, nodeId, {
      tipo: "alta",
      saleId: originalId,
      origin: jobOrigin("operator_script"),
      entorno: "production",
      input: {
        IDEmisorFactura: template.IDFactura.IDEmisorFactura,
        NumSerieFactura: "A/700",
        FechaExpedicionFactura: issuedAt,
        NombreRazonEmisor: template.NombreRazonEmisor,
        TipoFactura: tipoFactura as RegistroAlta["TipoFactura"],
        ...(tipoRectificativa !== undefined && {
          TipoRectificativa: tipoRectificativa,
          FacturasRectificadas: [earlierInvoice],
        }),
        ...(tipoRectificativa === "S" && {
          ImporteRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
        }),
        ...(tipoFactura === "F3" && { FacturasSustituidas: [earlierInvoice] }),
        ...(full && { Destinatarios: storedCustomer }),
        DescripcionOperacion: template.DescripcionOperacion,
        Desglose: template.Desglose,
        CuotaTotal: template.CuotaTotal,
        ImporteTotal: template.ImporteTotal,
        SistemaInformatico: template.SistemaInformatico,
        generadoEn: issuedAt,
        offsetMinutes: 60,
      },
    });
  });
}

function correctiveSale(counterparty: Counterparty | null): SaleForFiscalRecord {
  return {
    origin: deviceOrigin(deviceId),
    nodeId,
    saleId: correctiveId,
    seriesId,
    seriesCode: "R",
    invoiceNumber: 900,
    issuedAt: laterDay,
    offsetMinutes: 60,
    descriptionOfOperation: "Rectificacion por diferencias",
    total: decimal("-12.10"),
    vatBreakdown: [{ rate: decimal("21.00"), base: decimal("-10.00"), tax: decimal("-2.10") }],
    counterparty,
  };
}

type Reason = "article_80" | "other";

async function correct(
  counterparty: Counterparty | null,
  reason: Reason = "article_80",
  links: Partial<typeof sales.$inferInsert> = {
    correctsSaleId: originalId,
    correctionReason: reason,
  },
) {
  await insertSale(correctiveId, 900, laterDay, links);
  return withTransaction(suite.db, (tx) =>
    backend.recordCorrection(tx, correctiveSale(counterparty), {
      correctsSaleId: originalId,
      reason,
    }),
  );
}

async function filedCorrective() {
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where sale_id = ${correctiveId}`,
  );
  return rows.map((row) => decodeRegistroRow(row));
}

async function registroCount() {
  const { rows } = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from verifactu_records`,
  );
  return rows[0]!.n;
}

/** `filing` refused for the original's type alone, with no reason and no `replaces`. */
async function expectRefused(filing: Promise<unknown>, tipoFactura: string) {
  const refusal = await filing.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(refusal).toBeInstanceOf(AppError);
  expect({ code: (refusal as AppError).code, params: (refusal as AppError).params }).toEqual({
    code: "fiscal.correction_unsupported",
    params: { saleId: originalId, tipoFactura },
  });
}

const originals: (Original & { label: string })[] = [
  { label: "F1", tipoFactura: "F1" },
  { label: "F2", tipoFactura: "F2" },
  { label: "F3", tipoFactura: "F3" },
  { label: 'R1 "I"', tipoFactura: "R1", tipoRectificativa: "I" },
  { label: 'R4 "S"', tipoFactura: "R4", tipoRectificativa: "S" },
  { label: 'R4 "I"', tipoFactura: "R4", tipoRectificativa: "I" },
  { label: 'R5 "S"', tipoFactura: "R5", tipoRectificativa: "S" },
  { label: 'R5 "I"', tipoFactura: "R5", tipoRectificativa: "I" },
];
const filed: Record<string, "R1" | "R4" | "R5"> = {
  "F1 customer article_80": "R1",
  'R4 "S" customer article_80': "R1",
  "F2 none article_80": "R5",
  'R5 "S" none article_80': "R5",
  "F1 customer other": "R4",
  'R4 "S" customer other': "R4",
  "F2 none other": "R5",
  'R5 "S" none other': "R5",
};
const grid = originals.flatMap((original) =>
  (["customer", "none"] as const).flatMap((sale) =>
    (["article_80", "other"] as const).map((reason) => ({
      ...original,
      sale,
      reason,
      files: filed[`${original.label} ${sale} ${reason}`],
    })),
  ),
);

describe("recordCorrection — the record type a correction files", () => {
  it.each(grid.filter((cell) => cell.files !== undefined))(
    "files an $files by differences against an original $label, the sale naming $sale, for $reason",
    async ({ tipoFactura, tipoRectificativa, sale, reason, files }) => {
      await originalOf({ tipoFactura, ...(tipoRectificativa && { tipoRectificativa }) });

      const ref = await correct(sale === "customer" ? handedCustomer : null, reason);

      const rows = await filedCorrective();
      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      const { rows: corrected } = await suite.db.execute<{ id_emisor_factura: string }>(
        sql`select id_emisor_factura from verifactu_records where sale_id = ${originalId}`,
      );
      expect(ref.recordId).toBe(row.id);
      expect({
        tipoFactura: row.tipo_factura,
        tipoRectificativa: row.tipo_rectificativa,
        importeRectificacion: row.importe_rectificacion,
        facturasRectificadas: row.facturas_rectificadas,
        destinatarios: row.destinatarios,
      }).toEqual({
        tipoFactura: files,
        tipoRectificativa: "I",
        importeRectificacion: null,
        facturasRectificadas: {
          IDFacturaRectificada: [
            {
              IDEmisorFactura: corrected[0]!.id_emisor_factura,
              NumSerieFactura: "A/700",
              FechaExpedicionFactura: "02-03-2026",
            },
          ],
        },
        destinatarios: files === "R5" ? null : storedCustomer,
      });
      expect(validate(fromRegistroRow(row) as RegistroAlta, { now: laterDay })).toEqual([]);
    },
  );

  it.each(grid.filter((cell) => cell.files === undefined))(
    "refuses a correction of an original $label, the sale naming $sale, for $reason, and records nothing",
    async ({ tipoFactura, tipoRectificativa, sale, reason }) => {
      await originalOf({ tipoFactura, ...(tipoRectificativa && { tipoRectificativa }) });
      const before = await registroCount();

      await expectRefused(
        correct(sale === "customer" ? handedCustomer : null, reason),
        tipoFactura,
      );
      expect(await filedCorrective()).toEqual([]);
      expect(await registroCount()).toBe(before);
    },
  );
});

describe("recordCorrection — a restatement is not corrected as an invoice", () => {
  it.each([
    { tipoFactura: "R4", sale: "customer" },
    { tipoFactura: "R5", sale: "none" },
  ] as const)(
    "refuses a correction of an $tipoFactura by substitution that replaces nothing, the sale naming $sale, and records nothing",
    async ({ tipoFactura, sale }) => {
      await originalOf({ tipoFactura, tipoRectificativa: "S", restatement: true });
      const before = await registroCount();

      // The database refuses to store a corrective of a restatement, so this one links to nothing.
      await expectRefused(
        correct(sale === "customer" ? handedCustomer : null, "article_80", {}),
        tipoFactura,
      );
      expect(await filedCorrective()).toEqual([]);
      expect(await registroCount()).toBe(before);
    },
  );
});

describe("correctionRecordType", () => {
  it.each([
    { tipo_factura: "R5", namesCustomer: false, files: "R5" },
    { tipo_factura: "R4", namesCustomer: true, files: "R1" },
  ] as const)(
    "answers $files for an $tipo_factura by substitution only when it is a replacement",
    ({ tipo_factura, namesCustomer, files }) => {
      const original = { tipo_factura, tipo_rectificativa: "S" };
      expect(
        correctionRecordType({ ...original, replacement: true }, namesCustomer, "article_80"),
      ).toBe(files);
      expect(
        correctionRecordType({ ...original, replacement: false }, namesCustomer, "article_80"),
      ).toBe(undefined);
    },
  );

  it("answers nothing for a correction by differences, whatever its sale says", () => {
    expect(
      correctionRecordType(
        { tipo_factura: "R5", tipo_rectificativa: "I", replacement: true },
        false,
        "article_80",
      ),
    ).toBe(undefined);
  });

  it.each([
    {
      tipo_factura: "F1",
      tipo_rectificativa: null,
      replacement: false,
      article_80: "R1",
      other: "R4",
    },
    {
      tipo_factura: "R4",
      tipo_rectificativa: "S",
      replacement: true,
      article_80: "R1",
      other: "R4",
    },
    {
      tipo_factura: "F2",
      tipo_rectificativa: null,
      replacement: false,
      article_80: "R5",
      other: "R5",
    },
    {
      tipo_factura: "R5",
      tipo_rectificativa: "S",
      replacement: true,
      article_80: "R5",
      other: "R5",
    },
  ] as const)(
    "answers $article_80 for an article 80 reason and $other for another, for an $tipo_factura",
    ({ article_80, other, ...original }) => {
      const namesCustomer = article_80 === "R1";
      expect(correctionRecordType(original, namesCustomer, "article_80")).toBe(article_80);
      expect(correctionRecordType(original, namesCustomer, "other")).toBe(other);
    },
  );

  it.each(["R4", "R5"])(
    "answers nothing for another reason on an %s by substitution that is not a replacement",
    (tipo_factura) => {
      const original = { tipo_factura, tipo_rectificativa: "S", replacement: false };
      for (const namesCustomer of [true, false]) {
        expect(correctionRecordType(original, namesCustomer, "other")).toBe(undefined);
      }
    },
  );

  it.each(["F3", "R1", "R4", "R5"])(
    "answers nothing for an %s that is not a replacement, whatever the reason",
    (tipo_factura) => {
      const original = {
        tipo_factura,
        tipo_rectificativa: tipo_factura === "F3" ? null : "I",
        replacement: false,
      };
      for (const namesCustomer of [true, false]) {
        expect(correctionRecordType(original, namesCustomer, "other")).toBe(undefined);
      }
    },
  );
});
