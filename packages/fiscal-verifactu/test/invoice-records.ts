import { eq, inArray, sql } from "drizzle-orm";
import { withTransaction, type Database } from "@waitron/db";
import {
  serializeEnvio,
  validate,
  type RegistroAlta,
  type EnvioRegistro,
  type ValidationIssue,
} from "@waitron/verifactu";
import { openFilingCase } from "../src/filing-cases.js";
import type { IdentityChangeView, InvoiceIdView } from "../src/filing-overview-types.js";
import { decodeRegistroRow, fromRegistroRow, type RegistroRow } from "../src/registro-row.js";
import { verifactuSubmissions } from "../src/schema/verifactu-submissions.js";
import { verifactuRecords } from "../src/schema/verifactu-records.js";
import type { verifactuIdentities } from "../src/schema/verifactu-identities.js";
import { seedPendingEnvios } from "./drain-fixtures.js";

/** English names for fiscal tables and AEAT's invoice fields, for suites outside this package. */
export const invoiceRecords = verifactuRecords;

export function filedInvoiceXml(db: Database, saleId: string): string {
  const [row] = db.all<RegistroRow>(sql`select * from verifactu_records where sale_id = ${saleId}`);
  return serializeEnvio(
    { ObligadoEmision: { NombreRazon: row!.nombre_razon_emisor, NIF: row!.id_emisor_factura } },
    [{ RegistroAlta: fromRegistroRow(decodeRegistroRow(row!)) as RegistroAlta }],
  );
}

export function recordInvoiceNumber(row: typeof verifactuRecords.$inferSelect): string {
  return row.numSerieFactura;
}

/** Every stored invoice number, sorted as text. */
export function storedInvoiceNumbers(db: Database): string[] {
  return db
    .all<{
      n: string;
    }>(sql`select num_serie_factura as n from verifactu_records order by num_serie_factura`)
    .map((row) => row.n);
}

/** The totals sent in `batch`, each with whether AEAT is told that it refused the invoice before and
 * holds nothing of it. */
export const sentTotals = (batch: EnvioRegistro[]) =>
  batch.map((entry) => {
    const sent = "RegistroAlta" in entry ? entry.RegistroAlta : undefined;
    const again = sent?.Subsanacion === "S" && sent.RechazoPrevio === "X";
    return { total: sent?.ImporteTotal, again };
  });

export function heldInvoice(
  number: string,
  issuedOn: string,
): NonNullable<IdentityChangeView["lastHeldInvoice"]> {
  return { numSerieFactura: number, fechaExpedicionFactura: issuedOn };
}

export function aeatInvoiceNumber(invoice: Pick<InvoiceIdView, "NumSerieFactura">): string {
  return invoice.NumSerieFactura;
}

export function registrationInstallationName(row: typeof verifactuIdentities.$inferSelect): string {
  return row.numeroInstalacion;
}

/** The invoice kind (F1, F2, F3, R4, R5) each listed sale was filed as; a cancellation record
 * carries no kind and is left out. */
export async function filedKindsBySale(
  db: Database,
  saleIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await db
    .select({ saleId: verifactuRecords.saleId, kind: verifactuRecords.tipoFactura })
    .from(verifactuRecords)
    .where(inArray(verifactuRecords.saleId, [...saleIds]));
  return new Map(
    rows.flatMap(({ saleId, kind }) => (saleId === null || kind === null ? [] : [[saleId, kind]])),
  );
}

/** The kind and total each listed sale was filed with, as stored; a cancellation record is left out. */
export async function filedSales(
  db: Database,
  saleIds: readonly string[],
): Promise<Map<string, { kind: string; total: string | null }>> {
  const rows = await db
    .select({
      saleId: verifactuRecords.saleId,
      kind: verifactuRecords.tipoFactura,
      total: verifactuRecords.importeTotal,
    })
    .from(verifactuRecords)
    .where(inArray(verifactuRecords.saleId, [...saleIds]));
  return new Map(
    rows.flatMap(({ saleId, kind, total }) =>
      saleId === null || kind === null ? [] : [[saleId, { kind, total }]],
    ),
  );
}

/** The records filed for an order's own sales, oldest first: each one's number, dates and total in
 * cents, and the cents its sale was settled with. */
export function filedForOrder(db: Database, orderId: string) {
  return db.all<{
    number: string;
    total: number;
    operationDate: string | null;
    issueDate: string;
    tendered: number;
  }>(sql`
    select r.num_serie_factura as number,
      cast(round(r.importe_total * 100) as integer) as total,
      r.fecha_operacion as operationDate, r.fecha_expedicion_factura as issueDate,
      (select coalesce(sum(t.amount), 0) from tenders t where t.sale_id = s.id) as tendered
    from verifactu_records r join sales s on s.id = r.sale_id
    where s.working_order_id = ${orderId} order by r.rowid`);
}

/** A sale's filed invoice record, as AEAT receives it, under English names. */
export interface FiledInvoice {
  /** `TipoFactura`: F1, F2, F3, R4 or R5. */
  kind: string;
  /** `ImporteTotal`. */
  total: string;
  /** `CuotaTotal`. */
  vatTotal: string;
  /** `DescripcionOperacion`. */
  description: string;
  /** `Desglose`, each line as `[rate, base, tax]`. */
  breakdown: [string, string, string][];
  /** The errors the local Veri*Factu validator (`validate`, as of `now`) reports for the record. */
  errors: ValidationIssue[];
}

/** Every invoice record filed for the sale; a cancellation record throws. */
export function filedInvoicesOf(db: Database, saleId: string, now: Date): FiledInvoice[] {
  return db
    .all<RegistroRow>(sql`select * from verifactu_records where sale_id = ${saleId}`)
    .map((row) => {
      const record = fromRegistroRow(decodeRegistroRow(row));
      if (!("TipoFactura" in record)) throw new Error(`sale ${saleId} has a cancellation record`);
      return {
        kind: record.TipoFactura,
        total: record.ImporteTotal,
        vatTotal: record.CuotaTotal,
        description: record.DescripcionOperacion,
        breakdown: record.Desglose.map((line) => [
          String(line.TipoImpositivo),
          String(line.BaseImponibleOimporteNoSujeto),
          String(line.CuotaRepercutida),
        ]),
        errors: validate(record, { now }).filter((issue) => issue.severity === "error"),
      };
    });
}

/** One `Desglose` line, under English names. */
export interface FiledBreakdownLine {
  /** `Impuesto`. */
  taxKind?: string;
  /** `ClaveRegimen`. */
  regime?: string;
  /** `CalificacionOperacion`, or `OperacionExenta` on an exempt line. */
  treatment: string;
  /** `TipoImpositivo`. */
  rate?: string;
  /** `BaseImponibleOimporteNoSujeto`. */
  base: string;
  /** `CuotaRepercutida`. */
  vat?: string;
}

/** A sale's one filed invoice record, under English names, with the invoices it corrects. */
export interface FiledInvoiceRecord {
  /** `IDEmisorFactura`. */
  issuerTaxId: string;
  /** `NumSerieFactura`. */
  number: string;
  /** `FechaExpedicionFactura`, the issue day. */
  issuedOn: string;
  /** `TipoFactura`: F1, F2, F3, R4 or R5. */
  kind: string;
  /** `TipoRectificativa`, or null on an invoice that corrects nothing. */
  correctionKind: string | null;
  /** `ImporteTotal`. */
  total: string;
  /** `CuotaTotal`. */
  vatTotal: string;
  breakdown: FiledBreakdownLine[];
  /** `FacturasRectificadas`: each corrected invoice's issuer, number and issue day. */
  corrects: { issuerTaxId: string; number: string; issuedOn: string }[];
  /** `ImporteRectificacion`'s `BaseRectificada` and `CuotaRectificada`; absent when the record
   * states no `ImporteRectificacion`. */
  rectifiedAmount?: { base: string; vat: string };
  /** `FechaOperacion`; absent when the record states none. */
  operationDate?: string;
}

/** The sale's filed invoice record; throws unless the sale has exactly one record, an invoice. With
 * `resent`, a sale may have several, and the last one filed answers. */
export function filedInvoiceOf(db: Database, saleId: string, resent = false): FiledInvoiceRecord {
  const rows = db.all<RegistroRow>(
    sql`select * from verifactu_records where sale_id = ${saleId} order by secuencia`,
  );
  if (rows.length !== 1 && !(resent && rows.length > 1))
    throw new Error(`sale ${saleId} has ${rows.length} records`);
  const record = fromRegistroRow(decodeRegistroRow(rows.at(-1)!));
  if (!("TipoFactura" in record)) throw new Error(`sale ${saleId} has a cancellation record`);
  const amount = record.ImporteRectificacion;
  return {
    issuerTaxId: record.IDFactura.IDEmisorFactura,
    number: record.IDFactura.NumSerieFactura,
    issuedOn: record.IDFactura.FechaExpedicionFactura,
    kind: record.TipoFactura,
    correctionKind: record.TipoRectificativa ?? null,
    total: record.ImporteTotal,
    vatTotal: record.CuotaTotal,
    breakdown: record.Desglose.map((line) => ({
      taxKind: line.Impuesto,
      regime: line.ClaveRegimen,
      treatment: line.CalificacionOperacion ?? line.OperacionExenta!,
      rate: line.TipoImpositivo,
      base: line.BaseImponibleOimporteNoSujeto,
      vat: line.CuotaRepercutida,
    })),
    corrects: (record.FacturasRectificadas?.IDFacturaRectificada ?? []).map((invoice) => ({
      issuerTaxId: invoice.IDEmisorFactura,
      number: invoice.NumSerieFactura,
      issuedOn: invoice.FechaExpedicionFactura,
    })),
    ...(amount !== undefined && {
      rectifiedAmount: { base: amount.BaseRectificada, vat: amount.CuotaRectificada },
    }),
    ...(record.FechaOperacion !== undefined && { operationDate: record.FechaOperacion }),
  };
}

/** How many of AEAT's refusals of `filed` are open: their cases, and their alerts. */
export const openRefusalsOf = (db: Database, filed: { id: string }[]) =>
  db.all<{ cases: number; alerts: number }>(sql`
    select count(*) filter (where case_cause is not null and case_resolved_at is null) as cases,
      count(i.id) as alerts
    from verifactu_records r join verifactu_submissions on registro_id = r.id
    left join incidents i on i.acknowledged_at is null and i.params ->> '$.registroId' = r.id
    where r.sale_id in ${filed.map(({ id }) => id)}`)[0];

/** The customers named on sale `saleId`'s one record (`Destinatarios`). */
export function filedRecipientsOf(db: Database, saleId: string): { name: string; taxId: string }[] {
  const [row] = db.all<{ customers: string | null }>(
    sql`select destinatarios as customers from verifactu_records where sale_id = ${saleId}`,
  );
  if (row?.customers == null) return [];
  return (
    JSON.parse(row.customers) as { IDDestinatario: { NombreRazon: string; NIF: string }[] }
  ).IDDestinatario.map(({ NombreRazon, NIF, ...rest }) => ({
    name: NombreRazon,
    taxId: NIF,
    ...rest,
  }));
}

/** The sale's one record's place on its chain, under English names: its sequence number,
 * invoice number and hash, and the invoice number and hash it names as the record before it (null
 * at a chain's start). */
export function chainPlaceOf(
  db: Database,
  saleId: string,
): {
  sequence: number;
  number: string;
  hash: string;
  previous: { number: string; hash: string } | null;
} {
  const rows = db.all<{
    sequence: number;
    number: string;
    hash: string;
    previous_number: string | null;
    previous_hash: string | null;
  }>(sql`select secuencia as sequence, num_serie_factura as number, huella as hash,
           anterior_num_serie_factura as previous_number, anterior_huella as previous_hash
         from verifactu_records where sale_id = ${saleId}`);
  if (rows.length !== 1) throw new Error(`sale ${saleId} has ${rows.length} records`);
  const [row] = rows;
  return {
    sequence: row!.sequence,
    number: row!.number,
    hash: row!.hash,
    previous:
      row!.previous_hash === null
        ? null
        : { number: row!.previous_number!, hash: row!.previous_hash },
  };
}

/** Whether the sale's one record sits on the chain `nodeId` holds open now. */
export function onOpenChainOf(db: Database, saleId: string, nodeId: string): boolean {
  const rows = db.all<{ open: number }>(sql`
    select i.revocado_en is null and i.node_id = ${nodeId} as open
    from verifactu_records r join verifactu_identities i on i.id = r.sif_id
    where r.sale_id = ${saleId}`);
  return rows.length === 1 && rows[0]!.open === 1;
}

/** Each record filed for the sale in chain order: an invoice or a cancellation, and its stored
 * filing state (null before one is queued). */
export async function filedRecordsOf(
  db: Database,
  saleId: string,
): Promise<{ kind: "invoice" | "cancellation"; state: string | null }[]> {
  const rows = await db
    .select({ kind: verifactuRecords.tipoRegistro, state: verifactuSubmissions.estado })
    .from(verifactuRecords)
    .leftJoin(verifactuSubmissions, eq(verifactuSubmissions.registroId, verifactuRecords.id))
    .where(eq(verifactuRecords.saleId, saleId))
    .orderBy(verifactuRecords.secuencia);
  return rows.map(({ kind, state }) => ({
    kind: kind === "alta" ? "invoice" : "cancellation",
    state,
  }));
}

/** Every invoice filed against `saleId`, in number order: its record's invoice type, whether it
 * corrects by differences or replaces, its series' purpose, the customer it names and its total in
 * cents. */
export function correctiveRecordsOf(
  db: Database,
  saleId: string,
): {
  type: string;
  by: "differences" | "replacement" | null;
  purpose: string;
  customer: string | null;
  total: number;
}[] {
  return db.all(sql`
    select r.tipo_factura as type,
           case r.tipo_rectificativa when 'I' then 'differences' when 'S' then 'replacement' end as by,
           ser.purpose as purpose, s.counterparty_tax_id as customer, s.total as total
    from sales s
    join invoice_series ser on ser.id = s.series_id
    join verifactu_records r on r.sale_id = s.id
    where s.corrects_sale_id = ${saleId}
    order by s.invoice_number`);
}

/** Every invoice filed against `saleId`, in number order: its record's invoice type, whether it
 * corrects by differences or replaces, its number, the customers its record names (any field
 * other than the name and tax number kept under AEAT's own key) and the numbers of the invoices it
 * corrects. */
export function correctiveRecipientsOf(
  db: Database,
  saleId: string,
): {
  type: string;
  by: "differences" | "replacement" | null;
  number: string;
  customers: { name: string; taxId: string }[];
  corrects: string[];
}[] {
  return db
    .all<{ type: string; by: string | null; number: string; customer: string; names: string }>(
      sql`select r.tipo_factura as type, r.tipo_rectificativa as by,
                 r.num_serie_factura as number, r.destinatarios as customer,
                 r.facturas_rectificadas as names
          from sales s join verifactu_records r on r.sale_id = s.id
          where s.corrects_sale_id = ${saleId} order by s.invoice_number`,
    )
    .map((row) => ({
      type: row.type,
      by: row.by === "I" ? "differences" : row.by === "S" ? "replacement" : null,
      number: row.number,
      customers: (
        JSON.parse(row.customer) as { IDDestinatario: { NombreRazon: string; NIF: string }[] }
      ).IDDestinatario.map(({ NombreRazon, NIF, ...rest }) => ({
        name: NombreRazon,
        taxId: NIF,
        ...rest,
      })),
      corrects: (
        JSON.parse(row.names) as { IDFacturaRectificada: { NumSerieFactura: string }[] }
      ).IDFacturaRectificada.map((named) => named.NumSerieFactura),
    }));
}

/** Stores AEAT's refusal, with `code`, as the filing reply to one record. */
export async function refuseRecord(db: Database, recordId: string, code: string): Promise<void> {
  await db
    .update(verifactuSubmissions)
    .set({ estado: "rechazado", codigoError: code })
    .where(eq(verifactuSubmissions.registroId, recordId));
}

/** `count` records waiting to be sent, generated on 2026-07-20 (`seedPendingEnvios`), under a new
 * venue's identity or the named one. */
export async function seedWaitingRecords(
  db: Database,
  options: {
    count: number;
    identity?: { nodeId: string; taxId: string };
    environment?: "production" | "preproduction";
  },
): Promise<{ recordIds: string[] }> {
  const seeded = await seedPendingEnvios(db, {
    count: options.count,
    ...(options.identity && {
      identity: { nodeId: options.identity.nodeId, nif: options.identity.taxId },
    }),
    ...(options.environment && { entorno: options.environment }),
  });
  return { recordIds: seeded.registroIds };
}

/** Refuses one record and opens its case; raises no incident. */
export async function refuseWithCase(db: Database, recordId: string): Promise<void> {
  await refuseRecord(db, recordId, "1239");
  await withTransaction(db, (tx) =>
    openFilingCase(tx, {
      registroId: recordId,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1239, mensaje: null, csv: null },
      now: new Date(),
    }),
  );
}

const answered = (db: Database, saleId: string, estado: "pendiente" | "aceptado") =>
  void db.run(sql`update verifactu_submissions set estado = ${estado}, codigo_error = null
    where registro_id = (select id from verifactu_records where sale_id = ${saleId})`);

/** Puts the record of `saleId` back to waiting for AEAT's answer. */
export const markUnanswered = (db: Database, saleId: string) => answered(db, saleId, "pendiente");

/** Has AEAT accept the record of `saleId`, whatever it answered before. */
export const markAccepted = (db: Database, saleId: string) => answered(db, saleId, "aceptado");
