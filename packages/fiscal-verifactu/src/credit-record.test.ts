import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { formatInvoiceNumber } from "@waitron/core";
import {
  allocateInvoiceNumber,
  captureError,
  sales,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { CreditAdmission, FiscalBackend, SaleForFiscalRecord } from "@waitron/fiscal";
import {
  AppError,
  decimal,
  deviceOrigin,
  saleId as brandSaleId,
  type SaleId,
} from "@waitron/shared";
import { validate, type RegistroAlta } from "@waitron/verifactu";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedFixtureSif } from "../test/sif-fixture.js";
import { steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";
import { appendToChain } from "./chain.js";
import { decodeRegistroRow, fromRegistroRow } from "./registro-row.js";
import { currentSif } from "./registro-sif.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { altaFor, seedNode, seedSale, type SeededNode } from "./testing/seed.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
type Estado = (typeof verifactuSubmissions.$inferInsert)["estado"];

let node: SeededNode;
let backend: VerifactuBackend;
let invoice: number;
let second: number;
let creditNumber: number;

beforeEach(async () => {
  node = await seedNode(suite.db);
  invoice = 0;
  second = 0;
  creditNumber = 1000;
  backend = new VerifactuBackend({
    deploymentEnvironment: "preproduction",
    db: suite.db,
    clock: steadyClock,
  });
});

/** A restatement's sale as core stores one: it corrects and restates `target`, filing `altaFor`'s figures. */
function restatementOf(target: SaleId) {
  return {
    correctsSaleId: target,
    restatesSaleId: target,
    restatedTotal: 12345,
    restatedVatBreakdown: [{ rate: "21.00", base: "102.02", tax: "21.43" }],
  };
}

/** Files one alta of a receipt through the chain writer, its submission in `estado` (none when null). */
async function file(
  options: {
    estado?: Estado | null;
    tipo?: "F1" | "F2" | "R5";
    byReplacement?: true;
    byRestatement?: true;
    sale?: SaleId;
    fixes?: { registroId: string; number: number };
  } = {},
): Promise<{ saleId: SaleId; registroId: string; number: number }> {
  const number = options.fixes?.number ?? ++invoice;
  const saleId =
    options.sale ??
    (await seedSale(
      suite.db,
      node,
      number,
      options.byReplacement
        ? {
            correctsSaleId: await seedSale(suite.db, node, 5000 + number),
            replacesOriginal: true,
          }
        : options.byRestatement
          ? restatementOf(await seedSale(suite.db, node, 5000 + number))
          : {},
    ));
  const registroId = await withTransaction(suite.db, async (tx) => {
    const pending = altaFor(node, saleId, number, ++second, "preproduction");
    const tipo = options.tipo ?? "F2";
    const { id } = await appendToChain(tx, node.nodeId, {
      ...pending,
      ...(options.fixes === undefined ? {} : { correctsRegistroId: options.fixes.registroId }),
      input: {
        ...pending.input,
        TipoFactura: tipo,
        ...(tipo === "F1"
          ? {
              Destinatarios: { IDDestinatario: [{ NombreRazon: "Customer SL", NIF: "B12345674" }] },
            }
          : {}),
        ...(tipo === "R5"
          ? options.byReplacement
            ? {
                TipoRectificativa: "S",
                ImporteRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
              }
            : options.byRestatement
              ? {
                  TipoRectificativa: "S",
                  ImporteRectificacion: { BaseRectificada: "20.00", CuotaRectificada: "4.20" },
                }
              : { TipoRectificativa: "I" }
          : {}),
        ...(options.fixes === undefined ? {} : { Subsanacion: "S", RechazoPrevio: "X" }),
      },
    });
    const estado = options.estado === undefined ? "pendiente" : options.estado;
    if (estado !== null) await tx.insert(verifactuSubmissions).values({ registroId: id, estado });
    return id;
  });
  return { saleId, registroId, number };
}

/** Opens a new installation on this box, as a producer change does. */
async function openNewInstallation(): Promise<void> {
  await withTransaction(suite.db, async (tx) => {
    const { nif, idSistemaInformatico } = await currentSif(tx, node.nodeId);
    await seedFixtureSif(tx, { nodeId: node.nodeId, nif, idSistemaInformatico });
  });
}

/** Inserts the credit's own sale row, crediting `credited`, and returns its record input: −9.00 at 10%. */
async function insertCredit(
  tx: Transaction,
  credited: SaleId,
  issuedAt: Date,
  number: number,
): Promise<SaleForFiscalRecord> {
  const [row] = await tx
    .insert(sales)
    .values({
      source: "device",
      deviceId: node.deviceId,
      nodeId: node.nodeId,
      seriesId: node.seriesId,
      invoiceNumber: number,
      issuedAt: issuedAt.toISOString(),
      issuedOffsetMinutes: 120,
      total: -900,
      vatBreakdown: [],
      locale: "es",
      invoiceLocales: ["es"],
      fiscalBackend: "verifactu",
      fiscalState: "recorded",
      creditsSaleId: credited,
    })
    .returning({ id: sales.id });
  return {
    origin: deviceOrigin(node.deviceId),
    nodeId: node.nodeId,
    saleId: brandSaleId(row!.id),
    seriesId: node.seriesId as SaleForFiscalRecord["seriesId"],
    seriesCode: "GA",
    invoiceNumber: number,
    issuedAt,
    offsetMinutes: 120,
    descriptionOfOperation: "Venta en establecimiento",
    total: decimal("-9.00"),
    vatBreakdown: [{ rate: decimal("10.00"), base: decimal("-8.18"), tax: decimal("-0.82") }],
    counterparty: null,
  };
}

/** A committed credit sale row, for the cases that file it. */
function creditOf(credited: SaleId, issuedAt: Date): Promise<SaleForFiscalRecord> {
  return withTransaction(suite.db, (tx) => insertCredit(tx, credited, issuedAt, ++creditNumber));
}

const LATER_DAY = new Date("2026-07-22T08:00:00Z");
const SAME_DAY = new Date("2026-07-20T20:00:00Z");

/** Asks through the shared contract. */
function admission(saleId: SaleId): Promise<CreditAdmission> {
  const contract: FiscalBackend = backend;
  return withTransaction(
    suite.db,
    async (tx) => (await contract.creditAdmissionFor?.(tx, saleId))!,
  );
}

function recordCreditIn(
  tx: Transaction,
  sale: SaleForFiscalRecord,
  creditedSaleId: SaleId,
  operationDate?: string,
) {
  const contract: FiscalBackend = backend;
  return contract.recordCredit!(tx, sale, {
    creditedSaleId,
    ...(operationDate === undefined ? {} : { operationDate }),
  });
}

function recordCredit(sale: SaleForFiscalRecord, creditedSaleId: SaleId, operationDate?: string) {
  return withTransaction(suite.db, (tx) => recordCreditIn(tx, sale, creditedSaleId, operationDate));
}

async function storedRecords(saleId: SaleId) {
  const { rows } = await suite.db.execute<Record<string, unknown>>(
    sql`select * from verifactu_records where sale_id = ${saleId}`,
  );
  return rows.map((row) => decodeRegistroRow(row));
}

/** Everything a filing writes. */
const written = () =>
  suite.db.all(sql`select (select count(*) from verifactu_records) as records,
    (select count(*) from verifactu_submissions) as submissions`)[0];

const nextNumber = () =>
  withTransaction(suite.db, (tx) => allocateInvoiceNumber(tx, node.seriesId));

/**
 * Attempts a credit as a caller would: the credit's sale row, numbered from the series, and
 * `recordCredit` in one transaction. Checks the refusal left no record, no submission, no sale
 * row and the number still free, and returns the error.
 */
async function refusedCredit(
  credited: SaleId,
  options: { operationDate?: string; change?: Partial<SaleForFiscalRecord> } = {},
): Promise<unknown> {
  const number = await nextNumber();
  const before = written();
  let creditSaleId: SaleId | undefined;

  const error = await captureError(() =>
    withTransaction(suite.db, async (tx) => {
      const credit = await insertCredit(tx, credited, LATER_DAY, number);
      creditSaleId = credit.saleId;
      return recordCreditIn(tx, { ...credit, ...options.change }, credited, options.operationDate);
    }),
  );

  expect(creditSaleId).toBeDefined();
  expect(written()).toEqual(before);
  expect(await storedRecords(creditSaleId!)).toEqual([]);
  expect(suite.db.all(sql`select id from sales where id = ${creditSaleId!}`)).toEqual([]);
  expect(await nextNumber()).toBe(number);
  return error;
}

const eligible = (number: number) => ({
  eligible: true,
  original: { number: `A/${number}`, issuedAt: "2026-07-20" },
});

/**
 * Checks the receipt is admitted, then that its credit writes one F2 alta, queued to send, either
 * as the next record on the receipt's installation or as the first record of the current
 * installation.
 */
async function expectCredited(
  saleId: SaleId,
  number: number,
  chain: "next on the receipt's installation" | "first in the current installation",
): Promise<void> {
  expect(await admission(saleId)).toStrictEqual(eligible(number));

  const credit = await creditOf(saleId, LATER_DAY);
  const ref = await recordCredit(credit, saleId);

  const rows = await storedRecords(credit.saleId);
  expect(rows.map((row) => [row.tipo_registro, row.tipo_factura, row.importe_total])).toEqual([
    ["alta", "F2", "-9.00"],
  ]);
  expect(ref).toMatchObject({ backend: "verifactu", recordId: rows[0]!.id, state: "pending" });
  expect(
    suite.db.all(sql`select estado from verifactu_submissions where registro_id = ${rows[0]!.id}`),
  ).toEqual([{ estado: "pendiente" }]);

  const receiptRows = await storedRecords(saleId);
  expect(receiptRows).toHaveLength(1);
  const [receipt] = receiptRows;
  const link = ({ sif_id, primer_registro, anterior_huella }: (typeof rows)[number]) => ({
    sif_id,
    primer_registro,
    anterior_huella,
  });
  if (chain === "next on the receipt's installation") {
    expect(link(rows[0]!)).toEqual({
      sif_id: receipt!.sif_id,
      primer_registro: false,
      anterior_huella: receipt!.huella,
    });
  } else {
    const current = await withTransaction(suite.db, (tx) => currentSif(tx, node.nodeId));
    expect(current.id).not.toBe(receipt!.sif_id);
    expect(link(rows[0]!)).toEqual({
      sif_id: current.id,
      primer_registro: true,
      anterior_huella: null,
    });
  }
}

describe("a credit of a receipt", () => {
  it("queues one F2 alta at the negative figures, citing no invoice, filed on the handed earlier day", async () => {
    const { saleId } = await file();
    const credit = await creditOf(saleId, LATER_DAY);

    const ref = await recordCredit(credit, saleId, "2026-07-20");

    const rows = await storedRecords(credit.saleId);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(ref).toMatchObject({ backend: "verifactu", recordId: row.id, state: "pending" });
    expect({
      tipoRegistro: row.tipo_registro,
      tipoFactura: row.tipo_factura,
      tipoRectificativa: row.tipo_rectificativa,
      facturasRectificadas: row.facturas_rectificadas,
      numSerieFactura: row.num_serie_factura,
      fechaOperacion: row.fecha_operacion,
      importeTotal: row.importe_total,
      cuotaTotal: row.cuota_total,
      desglose: row.desglose,
      destinatarios: row.destinatarios,
    }).toEqual({
      tipoRegistro: "alta",
      tipoFactura: "F2",
      tipoRectificativa: null,
      facturasRectificadas: null,
      numSerieFactura: formatInvoiceNumber("GA", credit.invoiceNumber),
      fechaOperacion: "2026-07-20",
      importeTotal: "-9.00",
      cuotaTotal: "-0.82",
      desglose: [
        {
          ClaveRegimen: "01",
          CalificacionOperacion: "S1",
          BaseImponibleOimporteNoSujeto: "-8.18",
          TipoImpositivo: "10.00",
          CuotaRepercutida: "-0.82",
        },
      ],
      destinatarios: null,
    });
    // Not a new version of the credited receipt: a receipt of its own.
    expect(
      suite.db.all(sql`select corrects_registro_id from verifactu_records where id = ${row.id}`),
    ).toEqual([{ corrects_registro_id: null }]);
    const submissions = suite.db.all<{ estado: string }>(
      sql`select estado from verifactu_submissions where registro_id = ${row.id}`,
    );
    expect(submissions).toEqual([{ estado: "pendiente" }]);
    const record = fromRegistroRow(row) as RegistroAlta;
    expect(record).not.toHaveProperty("FacturasRectificadas");
    expect(validate(record, { now: LATER_DAY })).toEqual([]);
  });

  it("files no operation date when the handed day is the credit's own issue day", async () => {
    const { saleId } = await file();
    const credit = await creditOf(saleId, SAME_DAY);

    await recordCredit(credit, saleId, "2026-07-20");

    const [row] = await storedRecords(credit.saleId);
    expect(row!.fecha_operacion).toBeNull();
    const record = fromRegistroRow(row!) as RegistroAlta;
    expect(record).not.toHaveProperty("FechaOperacion");
    expect(validate(record, { now: SAME_DAY })).toEqual([]);
  });

  it("credits a replacement, an R5 by replacement", async () => {
    const { saleId, number } = await file({ tipo: "R5", byReplacement: true });
    expect(await admission(saleId)).toStrictEqual(eligible(number));

    const credit = await creditOf(saleId, LATER_DAY);
    await recordCredit(credit, saleId);
    expect(await storedRecords(credit.saleId)).toHaveLength(1);
  });

  it("admits a receipt waiting to be sent, and one AEAT has accepted", async () => {
    const waiting = await file({ estado: "pendiente" });
    const accepted = await file({ estado: "aceptado" });
    expect(await admission(waiting.saleId)).toStrictEqual(eligible(waiting.number));
    expect(await admission(accepted.saleId)).toStrictEqual(eligible(accepted.number));
  });

  it("admits a refused receipt a fix replaced, counting the two as one version", async () => {
    const original = await file({ estado: "rechazado" });
    await file({
      sale: original.saleId,
      fixes: { registroId: original.registroId, number: original.number },
    });
    expect(await admission(original.saleId)).toStrictEqual(eligible(original.number));
  });

  it("credits a receipt AEAT refused that no fix replaced", async () => {
    const { saleId, number } = await file({ estado: "rechazado" });
    await expectCredited(saleId, number, "next on the receipt's installation");
  });

  it.each(["pendiente", "enviando", "retenido", "detenido", "aceptado"] as const)(
    "credits an earlier installation's receipt whatever AEAT has answered (%s)",
    async (estado) => {
      const { saleId, number } = await file({ estado });
      await openNewInstallation();
      await expectCredited(saleId, number, "first in the current installation");
    },
  );
});

describe("refusals write no record and use no invoice number", () => {
  async function expectRefused(saleId: SaleId, reason: string) {
    expect(await admission(saleId)).toStrictEqual({ eligible: false, reason });

    const error = await refusedCredit(saleId, { operationDate: "2026-07-20" });

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "fiscal.credit_not_admitted", params: { saleId, reason } });
  }

  it("a voided receipt", async () => {
    const { saleId } = await file();
    await withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "test", node.nodeId));
    await expectRefused(saleId, "voided");
  });

  it("a receipt with no record", async () => {
    await expectRefused(await seedSale(suite.db, node, 50), "missing");
  });

  it("a full invoice, an F1", async () => {
    await expectRefused((await file({ tipo: "F1" })).saleId, "not_simplified");
  });

  it("a corrective by differences, an R5 'I'", async () => {
    await expectRefused((await file({ tipo: "R5" })).saleId, "not_simplified");
  });

  it("a restatement, an R5 'S' that replaces nothing", async () => {
    await expectRefused((await file({ tipo: "R5", byRestatement: true })).saleId, "not_simplified");
  });

  it("two first versions for one sale", async () => {
    const { saleId } = await file();
    await file({ sale: saleId });
    await expectRefused(saleId, "filing_versions_unusable");
  });
});

describe("recordCredit's own preconditions", () => {
  it.each(["20-07-2026", "2026-02-30", ""])(
    "refuses a malformed operation date %j as the record invalid, writing no record and no number",
    async (operationDate) => {
      const { saleId } = await file();

      const error = await refusedCredit(saleId, { operationDate });

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: "fiscal.record_invalid",
        params: { fields: ["FechaOperacion"], codes: ["FECHA_FORMAT"] },
      });
    },
  );

  it("throws a plain error for a credit naming a customer, writing nothing", async () => {
    const { saleId } = await file();

    const error = await refusedCredit(saleId, {
      change: {
        counterparty: { legalName: "Customer SL", taxId: "B12345674", countryCode: "ES" },
      },
    });

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(AppError);
    expect((error as Error).message).toMatch(/^recordCredit: /);
  });

  it.each(["9.00", "0.00"])(
    "throws a plain error for a total of %s, writing nothing",
    async (total) => {
      const { saleId } = await file();

      const error = await refusedCredit(saleId, { change: { total: decimal(total) } });

      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(AppError);
      expect((error as Error).message).toMatch(/^recordCredit: /);
    },
  );
});
