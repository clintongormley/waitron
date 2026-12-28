import { randomUUID } from "node:crypto";
import { invoiceSeries, sales, taxpayer, type Database, type Transaction } from "@waitron/db";
import {
  verifactuSubmissions,
  verifactuIdentities,
  verifactuRecords,
} from "@waitron/fiscal-verifactu";
import { seedDevice, seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { sql } from "drizzle-orm";

// Every row is written through its table definition, never raw SQL, so each column's `$defaultFn`
// runs and the JSON and list columns are encoded.

/**
 * The sale's issue instant, carrying the `+01:00` that `issued_offset_minutes` (60) records. The
 * record stores the same instant as a UTC `Date`; the offset survives in `offset_minutos`.
 */
const ISSUED_AT = "2026-07-20T19:20:30+01:00";

/** Deployment-environment stamp carried on a record (stored verbatim, never HASHED — CLAUDE.md §5). */
export type Entorno = "production" | "preproduction";

/** The FK closure a `verifactu_records` row hangs off. */
export interface FiscalIds {
  nodeId: string;
  seriesId: string;
  saleId: string;
  sifId: string;
}

/** A seeded record plus the parent ids it references. */
export interface SeededFiscalRegistro extends FiscalIds {
  registroId: string;
  huella: string;
  entorno: Entorno;
  secuencia: number;
}

// verifactu_identities carries UNIQUE (nif, id_sistema_informatico, numero_instalacion) and a suite shares
// one database, so each seed call takes a distinct installation number. Only the FIRST call in a
// database sets the taxpayer's tax id.
let seedSeq = 0;

/** Fresh random ids for one FK closure. Each test seeds its own so nothing collides on a fixed id. */
export function freshFiscalIds(overrides: Partial<FiscalIds> = {}): FiscalIds {
  return {
    nodeId: overrides.nodeId ?? randomUUID(),
    seriesId: overrides.seriesId ?? randomUUID(),
    saleId: overrides.saleId ?? randomUUID(),
    sifId: overrides.sifId ?? randomUUID(),
  };
}

export interface SeedParentsOptions {
  /** Fixed ids for the closure. Unless `reuseExistingParents`, the venue and node are seeded here and
   * their ids replace any given. Unset → all random. */
  ids?: Partial<FiscalIds>;
  /** verifactu_identities.numero_instalacion. Default: deterministic-unique per call. */
  numeroInstalacion?: number;
  /** Skip the `sales` insert, leaving the rest of the closure; {@link insertFiscalSale} plants it later. */
  skipSale?: boolean;
  /** The supplied ids already name a taxpayer, venue, node and series in this database. */
  reuseExistingParents?: boolean;
}

/** Inserts the single `sales` row of a FK closure. */
export async function insertFiscalSale(
  db: Database,
  ids: FiscalIds,
  workingOrderId?: string,
): Promise<void> {
  await db.insert(sales).values({
    id: ids.saleId,
    workingOrderId,
    // A reused venue with no device paired: its sale is a Demo seed one.
    source: sql`case when exists (select 1 from devices)
      then 'device' else 'demo_seed' end`,
    deviceId: sql`(select id from devices order by id limit 1)`,
    nodeId: ids.nodeId,
    seriesId: ids.seriesId,
    invoiceNumber: 1,
    issuedAt: ISSUED_AT,
    issuedOffsetMinutes: 60,
    total: 0,
    vatBreakdown: [],
    locale: "es",
    invoiceLocales: ["es"],
    fiscalBackend: "verifactu",
    fiscalState: "recorded",
  });
}

export async function seedFiscalParents(
  db: Database,
  opts: SeedParentsOptions = {},
): Promise<FiscalIds> {
  const ids = freshFiscalIds(opts.ids);
  const n = seedSeq++;
  const taxId = `899${String(n).padStart(6, "0")}K`;
  const numeroInstalacion = opts.numeroInstalacion ?? n + 1;

  if (opts.reuseExistingParents !== true) {
    await db
      .insert(taxpayer)
      .values({ id: 1, country: "ES", taxId, legalName: "Waitron SL" })
      .onConflictDoNothing({ target: taxpayer.id });
    await seedVenue(db, {
      name: "Main room",
      invoiceLocales: ["es"],
    });
    await seedDevice(db);
    ids.nodeId = await seedNode(db);
    await db.insert(invoiceSeries).values({ id: ids.seriesId, nodeId: ids.nodeId, code: "A" });
  }
  if (!opts.skipSale) await insertFiscalSale(db, ids);
  await db.insert(verifactuIdentities).values({
    id: ids.sifId,
    nodeId: ids.nodeId,
    nif: "89890001K",
    idSistemaInformatico: "WAITRON01",
    numeroInstalacion: String(numeroInstalacion),
  });
  return ids;
}

/** The four fields identifying the previous record. */
export interface AnteriorPointer {
  idEmisorFactura: string;
  numSerieFactura: string;
  /** ISO date (yyyy-mm-dd). */
  fechaExpedicionFactura: string;
  huella: string;
}

export interface RegistroOptions {
  /** Explicit verifactu_records.id. Default: a fresh random uuid. */
  id?: string;
  /** deployment environment stamped on the row — stored verbatim, never hashed. Default "production". */
  entorno?: Entorno;
  /** The 64-character fingerprint. Default `"F".repeat(64)`. */
  huella?: string;
  /** verifactu_records.secuencia. Default 1. */
  secuencia?: number;
  /** num_serie_factura. Default `A/${secuencia}`. */
  numSerie?: string;
  /**
   * The predecessor pointer. Set → `primer_registro=false` and the four `anterior_*` columns carry
   * these values (the verifactu_records_encadenamiento_ck "all four set" branch). Unset → `primer_registro=true`
   * and all four are NULL (the "all four null" branch).
   */
  anterior?: AnteriorPointer;
  /** fecha_hora_huso_gen_registro. Default the fixture sale's issue time. */
  generatedAt?: Date;
  /** The stored software block. Default `{}`, which names no producer. */
  sistemaInformatico?: Record<string, unknown>;
}

/**
 * Inserts one `verifactu_records` row against the given parent `ids`. Vary `secuencia` / `numSerie`
 * per row so two records do not trip verifactu_records_identidad_uq / verifactu_records_node_secuencia_uq.
 *
 * `entorno` is ALWAYS set: the invariant is that entorno is never HASHED, not that it is never
 * stored — a mirror must carry it so `drain` on the far side can still refuse the wrong environment.
 */
export async function insertFiscalRegistro(
  conn: Database | Transaction,
  ids: FiscalIds,
  opts: RegistroOptions = {},
): Promise<{ registroId: string; huella: string; entorno: Entorno; secuencia: number }> {
  const secuencia = opts.secuencia ?? 1;
  const huella = opts.huella ?? "F".repeat(64);
  const entorno: Entorno = opts.entorno ?? "production";
  const numSerie = opts.numSerie ?? `A/${secuencia}`;
  const registroId = opts.id ?? randomUUID();
  const a = opts.anterior;
  const [row] = await conn
    .insert(verifactuRecords)
    .values({
      id: registroId,
      source: sql`(select source from sales where id = ${ids.saleId})`,
      deviceId: sql`(select device_id from sales where id = ${ids.saleId})`,
      nodeId: ids.nodeId,
      sifId: ids.sifId,
      saleId: ids.saleId,
      secuencia,
      tipoRegistro: "alta",
      idEmisorFactura: "89890001K",
      numSerieFactura: numSerie,
      fechaExpedicionFactura: "2026-07-20",
      nombreRazonEmisor: "Waitron SL",
      tipoFactura: "F2",
      descripcionOperacion: "Venta en establecimiento",
      desglose: [],
      cuotaTotal: "12.35",
      importeTotal: "123.45",
      primerRegistro: a === undefined,
      sistemaInformatico: opts.sistemaInformatico ?? {},
      anteriorIdEmisorFactura: a?.idEmisorFactura ?? null,
      anteriorNumSerieFactura: a?.numSerieFactura ?? null,
      anteriorFechaExpedicionFactura: a?.fechaExpedicionFactura ?? null,
      anteriorHuella: a?.huella ?? null,
      fechaHoraHusoGenRegistro: opts.generatedAt ?? new Date(ISSUED_AT),
      offsetMinutos: 60,
      tipoHuella: "01",
      huella,
      entorno,
    })
    .returning({ id: verifactuRecords.id });
  return { registroId: row!.id, huella, entorno, secuencia };
}

/** {@link insertFiscalRegistro} under an English name, for suites the English-only guard reads. */
export const insertFiscalRecord = insertFiscalRegistro;

/** Options giving a record its own invoice number, so two records of one sale do not clash. */
export const numberedAs = (invoiceNumber: string): RegistroOptions => ({ numSerie: invoiceNumber });

/** {@link insertFiscalRecord} under its own invoice number, for suites the English-only guard reads. */
export const insertNumberedFiscalRecord = (db: Database, ids: FiscalIds, invoiceNumber: string) =>
  insertFiscalRegistro(db, ids, { numSerie: invoiceNumber });

/** The record filed for an order: whether it starts its chain (1 or 0), and the producer and
 * installation it names. */
export function filedRecordOf(db: Database, workingOrderId: string) {
  return db.all<{ first: number; producer: string; installation: string }>(sql`
    select r.primer_registro as first,
      json_extract(r.sistema_informatico, '$.NIF') as producer,
      i.numero_instalacion as installation
    from verifactu_records r
    join verifactu_identities i on i.id = r.sif_id
    join sales s on s.id = r.sale_id
    where s.working_order_id = ${workingOrderId}`)[0]!;
}

/** The total each record filed for an order states, the payments on account of it that got their own
 * receipts included, in the order they were filed. */
export function filedTotalsOf(db: Database | Transaction, workingOrderId: string): string[] {
  return db
    .all<{ total: string }>(
      sql`
    select importe_total as total from verifactu_records
    where sale_id in (
      select id from sales where working_order_id = ${workingOrderId}
      union select advance_sale_id from bill_advances where working_order_id = ${workingOrderId})
    order by rowid`,
    )
    .map(({ total }) => total);
}

/** The invoice type of each record filed for an order's own sale, in the order they were filed. */
export function filedInvoiceTypesOf(db: Database, workingOrderId: string): string[] {
  return db
    .all<{ kind: string }>(
      sql`
    select r.tipo_factura as kind from verifactu_records r
    join sales s on s.id = r.sale_id
    where s.working_order_id = ${workingOrderId}
    order by r.rowid`,
    )
    .map(({ kind }) => kind);
}

/** The producer the latest record filed names. */
export function lastFiledProducer(db: Database): string {
  return db.all<{ producer: string }>(sql`
    select json_extract(sistema_informatico, '$.NIF') as producer from verifactu_records
    order by rowid desc limit 1`)[0]!.producer;
}

/** Marks every record filed so far as accepted by the tax agency. */
export function acceptFiledRecords(db: Database): void {
  db.run(sql`update verifactu_submissions set estado = 'aceptado'`);
}

export interface SeedFiscalRegistroOptions extends SeedParentsOptions, RegistroOptions {
  /** Also seed an `verifactu_submissions` sidecar row for this record. `true` → estado 'pendiente'. */
  envio?: boolean | { estado?: string };
}

/** Seeds the record, its parents and, optionally, its submission. */
export async function seedFiscalRegistro(
  db: Database,
  opts: SeedFiscalRegistroOptions = {},
): Promise<SeededFiscalRegistro> {
  const ids = await seedFiscalParents(db, opts);
  const record = await insertFiscalRegistro(db, ids, opts);

  if (opts.envio) {
    const estado =
      typeof opts.envio === "object" ? (opts.envio.estado ?? "pendiente") : "pendiente";
    await db.insert(verifactuSubmissions).values({ registroId: record.registroId, estado });
  }

  return { ...ids, ...record };
}

export async function seedPreproductionFiscalRecord(db: Database, opts?: SeedParentsOptions) {
  const record = await seedFiscalRegistro(db, { ...opts, entorno: "preproduction" });
  return { id: record.registroId, nodeId: record.nodeId };
}
