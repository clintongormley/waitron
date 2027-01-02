import { eq, sql } from "drizzle-orm";
import type { RecordCorrectionInput, RecordSaleInput } from "@waitron/core";
import {
  invoiceSeries,
  saleLines,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import { jobOrigin, saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import type { NodeId, SaleId, SeriesId } from "@waitron/shared";
import type { RegistroAlta, VerifactuClient } from "@waitron/verifactu";
import { appendToChain } from "../src/chain.js";
import { caseEventByActionKey, openFilingCase } from "../src/filing-cases.js";
import { readFilingOverview } from "../src/filing-overview.js";
import type { FilingCaseView } from "../src/filing-overview-types.js";
import { decodeRegistroRow, fromRegistroRow } from "../src/registro-row.js";
import { verifactuRecords } from "../src/schema/verifactu-records.js";
import { verifactuSubmissions } from "../src/schema/verifactu-submissions.js";

export function savedSubmissionCounts(db: Database) {
  return db.all<{ state: string; n: number }>(
    sql`select estado as state, count(*) as n from verifactu_submissions group by estado`,
  );
}

const BASE = new Date("2026-03-01T13:05:00+01:00");

/**
 * A `resolveClient` for `drain` or `reconcile` that always returns `client`. Do NOT reach for this
 * in a test that cares WHEN the transport is resolved, or that needs a throwing one — write a
 * bespoke resolver instead.
 */
export function staticResolver(client: VerifactuClient): () => Promise<VerifactuClient> {
  return () => Promise.resolve(client);
}

/** Confident, fixed, +01:00. `anchor`/`currentAnchor` are stubs: `recordSale` never calls either. */
export const steadyClock: TrustedClock = {
  now: () => ({
    instant: BASE,
    offsetMinutes: 60,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("steadyClock: anchor() is not used by recordSale");
  },
  currentAnchor: () => null,
};

/**
 * Builds a `RecordSaleInput` from `@waitron/core`: 10.00 base + 2.10 tax at 21%, 2.10 base + 0.21
 * tax at 10%, taxable total 14.41. Its origin defaults to the readiness test's, which needs no
 * device row.
 */
export function saleInput(
  params: {
    nodeId: NodeId;
    seriesId: SeriesId;
  } & Partial<RecordSaleInput>,
): RecordSaleInput {
  const { nodeId, seriesId, ...overrides } = params;
  return {
    operationDescription: "Venta en establecimiento",
    origin: jobOrigin("readiness_test"),
    nodeId,
    seriesId,
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    total: "14.41",
    lines: [
      {
        lineNo: 1,
        name: "Café solo",
        descriptions: { "es-ES": "Café solo" },
        quantity: "2",
        unitPrice: "5.00",
        vatRate: "21.00",
        lineTotal: "10.00",
      },
      {
        lineNo: 2,
        name: "Agua",
        descriptions: { "es-ES": "Agua" },
        quantity: "1",
        unitPrice: "2.10",
        vatRate: "10.00",
        lineTotal: "2.10",
      },
    ],
    // Immediate settlement with the tip on the tender: sum(amount) 16.31 = total 14.41 + tip 1.90.
    settlement: {
      kind: "immediate",
      tenders: [{ method: "card", amount: "16.31", tipAmount: "1.90", settledAt: BASE }],
    },
    clock: steadyClock,
    ...overrides,
  };
}

const COFFEE = {
  lineNo: 1,
  name: "Coffee",
  descriptions: { "es-ES": "Coffee" },
  unitPrice: "5.00",
  vatRate: "21.00",
};

/** Two coffees, 12.10, paid in cash at `settledAt`. */
export const twoCoffees = (settledAt: Date) =>
  ({
    total: "12.10",
    lines: [{ ...COFFEE, quantity: "2", lineTotal: "10.00", lineGross: "12.10" }],
    settlement: {
      kind: "immediate",
      tenders: [{ method: "cash", amount: "12.10", tipAmount: "0.00", settledAt }],
    },
  }) satisfies Partial<RecordSaleInput>;

/** `count` of the coffees of `saleId` taken off, 6.05 each. */
export async function coffeesOff(
  db: Database,
  saleId: SaleId,
  count: 1 | 2,
): Promise<Pick<RecordCorrectionInput, "correctsSaleId" | "total" | "lines">> {
  const [coffee] = await db.select().from(saleLines).where(eq(saleLines.saleId, saleId));
  const [lineTotal, total] =
    count === 1 ? (["-5.00", "-6.05"] as const) : (["-10.00", "-12.10"] as const);
  const line = { ...COFFEE, quantity: `-${count}`, lineTotal, lineGross: total };
  return { correctsSaleId: saleId, total, lines: [{ ...line, correctsLineId: coffee!.id }] };
}

/** The node's series for full invoices (F), corrections of receipts (R) and of full invoices (RF). */
export async function seedOtherSeries(
  db: Database,
  nodeId: NodeId,
): Promise<Record<"F" | "R" | "RF", SeriesId>> {
  const rows = await db
    .insert(invoiceSeries)
    .values([
      { nodeId, code: "F", purpose: "full" },
      { nodeId, code: "R", purpose: "corrective" },
      { nodeId, code: "RF", purpose: "full_corrective" },
    ])
    .returning({ id: invoiceSeries.id, code: invoiceSeries.code });
  const ids = Object.fromEntries(rows.map(({ id, code }) => [code, brandSeriesId(id)]));
  return ids as Record<"F" | "R" | "RF", SeriesId>;
}

/** The stored invoice number and generation time of the record `recordId` names, for suites
 * outside this package that may not name its Spanish columns. */
export async function storedRecord(
  db: Database,
  recordId: string,
): Promise<{ invoiceNumber: string; generatedAt: Date } | undefined> {
  const [row] = await db
    .select({
      invoiceNumber: verifactuRecords.numSerieFactura,
      generatedAt: verifactuRecords.fechaHoraHusoGenRegistro,
    })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, recordId));
  return row;
}

/** Each record's node, and whether it is the first of its chain, for the same suites. */
export const recordStarts = (db: Database) =>
  db
    .select({ nodeId: verifactuRecords.nodeId, first: verifactuRecords.primerRegistro })
    .from(verifactuRecords);

/** Each record's sale, invoice number and filed box number, for the same suites. */
export const filedNumbers = (db: Database) =>
  db
    .select({
      saleId: verifactuRecords.saleId,
      number: verifactuRecords.numSerieFactura,
      box: sql<string>`json_extract(${verifactuRecords.sistemaInformatico}, '$.NumeroInstalacion')`,
    })
    .from(verifactuRecords);

/** Leaves every record of `saleId` refused by AEAT with `code` (by default `1112`, a future
 * date), as a drain pass does on its refusal. */
export async function refusedByAeat(
  db: Database | Transaction,
  saleId: string,
  code = "1112",
): Promise<void> {
  await db.execute(sql`
    update verifactu_submissions set estado = 'rechazado', codigo_error = ${code}
    where registro_id in (select id from verifactu_records where sale_id = ${saleId})
  `);
}

/** The one record of `saleId`, refused by AEAT with `code` (by default `1112`, a future date) with its case
 * opened at `now`: its id and issue day, for suites outside this package that may not name its
 * Spanish columns. */
export async function refusedWithCaseOpen(
  tx: Transaction,
  saleId: string,
  now: Date,
  code = 1112,
): Promise<{ recordId: string; issuedOn: string }> {
  const [record] = await tx
    .select({ recordId: verifactuRecords.id, issuedOn: verifactuRecords.fechaExpedicionFactura })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.saleId, saleId));
  await refusedByAeat(tx, saleId, String(code));
  await openFilingCase(tx, {
    registroId: record!.recordId,
    cause: "fiscal.registro_rechazado",
    evidence: { codigo: code, mensaje: null, csv: null },
    now,
  });
  return record!;
}

/** {@link refusedWithCaseOpen} on `saleId`'s record, and that case as node `nodeId`'s filing
 * overview shows it, for suites outside this package that may not name its Spanish fields. */
export async function refusedCaseOf(
  tx: Transaction,
  saleId: string,
  now: Date,
  nodeId: string,
  code?: number,
): Promise<FilingCaseView> {
  const { recordId } = await refusedWithCaseOpen(tx, saleId, now, code);
  const overview = await readFilingOverview(tx, { nodeId, limit: null });
  return overview.cases.find((each) => each.registroId === recordId)!;
}

/** The kind of the case event `actionKey` recorded, and the sale whose record it names as its
 * remedy (null for none), for suites outside this package that may not name its Spanish columns. */
export async function caseEventOutcome(
  tx: Transaction,
  actionKey: string,
): Promise<{ kind: "resolved" | "note"; remedySaleId: string | null } | undefined> {
  const event = await caseEventByActionKey(tx, actionKey);
  if (event === undefined) return undefined;
  if (event.remedyRegistroId === null) return { kind: event.kind, remedySaleId: null };
  const [remedy] = await tx
    .select({ saleId: verifactuRecords.saleId })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, event.remedyRegistroId));
  return { kind: event.kind, remedySaleId: remedy!.saleId };
}

/** Leaves every record of `saleId` waiting to be sent (`pendiente`). */
export async function waitingToBeSent(db: Database | Transaction, saleId: string): Promise<void> {
  await db.execute(sql`
    update verifactu_submissions set estado = 'pendiente'
    where registro_id in (select id from verifactu_records where sale_id = ${saleId})
  `);
}

/** Leaves every record of `saleId` accepted by AEAT. */
export async function acceptedByAeat(db: Database | Transaction, saleId: string): Promise<void> {
  await db.execute(sql`
    update verifactu_submissions set estado = 'aceptado'
    where registro_id in (select id from verifactu_records where sale_id = ${saleId})
  `);
}

/** A correction record of the sale's latest alta, as the record-correction remedy files one,
 * left in the delivery state given, or with no submission for `null`; it keeps the alta's
 * description unless given another. */
export async function fixedVersionOf(
  db: Database,
  nodeId: NodeId,
  saleId: string,
  estado: string | null,
  codigoError: string | null,
  description?: string,
) {
  await withTransaction(db, async (tx) => {
    const { rows } = await tx.execute<Record<string, unknown>>(sql`
      select * from verifactu_records r
      where sale_id = ${saleId} and tipo_registro = 'alta'
        and not exists (select 1 from verifactu_records n where n.corrects_registro_id = r.id)
    `);
    const stored = decodeRegistroRow(rows[0]!);
    const previous = fromRegistroRow(stored) as RegistroAlta;
    const appended = await appendToChain(tx, nodeId, {
      tipo: "alta",
      saleId: brandSaleId(saleId),
      origin: jobOrigin("operator_script"),
      entorno: "production",
      correctsRegistroId: stored.id,
      input: {
        IDEmisorFactura: previous.IDFactura.IDEmisorFactura,
        NumSerieFactura: previous.IDFactura.NumSerieFactura,
        FechaExpedicionFactura: new Date(
          Date.parse(`${stored.fecha_expedicion_factura}T00:00:00Z`) - 60 * 60_000,
        ),
        NombreRazonEmisor: previous.NombreRazonEmisor,
        TipoFactura: "F2",
        DescripcionOperacion: description ?? previous.DescripcionOperacion,
        Desglose: previous.Desglose,
        CuotaTotal: previous.CuotaTotal,
        ImporteTotal: previous.ImporteTotal,
        Subsanacion: "S",
        RechazoPrevio: estado === "rechazado" ? "X" : "N",
        SistemaInformatico: previous.SistemaInformatico,
        generadoEn: new Date("2026-03-02T10:00:00+01:00"),
        offsetMinutes: 60,
      },
    });
    if (estado !== null)
      await tx
        .insert(verifactuSubmissions)
        .values({ registroId: appended.id, estado, codigoError });
  });
}
