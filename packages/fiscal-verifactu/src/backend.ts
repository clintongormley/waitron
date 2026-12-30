import { correctionAdmissionFor } from "./correction-admission.js";
import { creditAdmissionFor, recordCredit } from "./credit-record.js";
import { refuseMalformedOperationDate } from "./operation-date.js";
import { correctionRecordType } from "./correction-record-type.js";
import { restatementFields, restatementFor } from "./restatement-record.js";
import { hasReturnedInvoices, returnedInvoices } from "./returned-invoices.js";
import { filedFiguresFor } from "./filed-figures.js";
import { readDeviceReceiptEvidence } from "./device-receipt-evidence.js";
import { toDetalleDesglose } from "./detalle-desglose.js";
// Registers this package's own error codes on the shared registry.
import "./errors.js";
import { and, eq, sql } from "drizzle-orm";
import { readTaxpayer, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { recipientIdentifierResult } from "@waitron/country-packs";
import { AppError, decimal, isCalendarDate, readSaleOrigin, sumDecimals } from "@waitron/shared";
import type { NodeId, SaleId } from "@waitron/shared";
import type {
  ClockStep,
  FutureDateRefusal,
  RefusedCorrectionInput,
  ReissuedCorrection,
  ClockStepRecorded,
  ClockStepRequest,
  CorrectionAdmission,
  CorrectionRequest,
  CreditAdmission,
  Counterparty,
  FiscalBackend,
  FiledFigures,
  FiledReceipt,
  FiledInvoiceEvidence,
  IdentityChangeNote,
  IdentityChangeOutcome,
  FiscalRecordRef,
  IntegrityReport,
  NodeRegistration,
  NotedIdentityChange,
  ReceiptQrText,
  SaleForFiscalRecord,
  SecondClock,
  TrustedClock,
  VatBreakdownLine,
} from "@waitron/fiscal";
import { prepareIssueClock } from "@waitron/fiscal";
import { formatInvoiceNumber } from "@waitron/core";
import { buildQrPayload, formatDate } from "@waitron/verifactu";
import type { SignedMembershipDocument } from "@waitron/membership";
import type {
  AltaInput,
  AnulacionInput,
  Destinatario,
  Environment,
  RegistroAlta,
  SistemaInformatico,
} from "@waitron/verifactu";
import { appendToChain, latestRecord, refuseUnlessServingPrimary } from "./chain.js";
import { filedInstallation } from "./filed-installation.js";
import { currentSif } from "./registro-sif.js";
import { assertNoActiveConflict } from "./conflict-evidence.js";
import type { SifRegistration } from "./registro-sif.js";
import { decodeRegistroRow, fromRegistroRow, toAeatDate } from "./registro-row.js";
import type { Entorno, RegistroRow } from "./registro-row.js";
import { queueSubmission } from "./queue-submission.js";
import { currentAltaRefused } from "./refused-current-alta.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { verifyChain } from "./verify.js";
import { refuseBeforeFirstIssueDate } from "./first-issue-date.js";
import { chainHeads, refuseUntilRecordable } from "./clock-behind.js";
import { latestFutureDateRefusal } from "./clock-future-refusal.js";
import { closeRefusedCases, heldOf } from "./refused-versions.js";
import { refusedCorrectionsDue, reissueRefusedCorrection } from "./refused-correction.js";
import { confirmClockStep, latestClockStep } from "./clock-step.js";
import { NOMBRE_RAZON_MAX } from "./venue-fields.js";
import {
  PRODUCER_PENDING,
  SOFTWARE_IDENTITY,
  producerFields,
  softwareVersion,
} from "./software-identity.js";
import type { SoftwareIdentity } from "./software-identity.js";
import { notedForRunning, refuseProducerChange } from "./producer-change.js";
import { openIdentityChange } from "./identity-change.js";

/** `FiscalRecordRef.backend`/`NodeRegistration.backend` — the regime-neutral interface's own
 * "which module produced this" tag. */
const BACKEND_ID = "verifactu";

/** The owner's €3,000 (A741), inside the validator's `F2_AMOUNT_LIMIT` (3,010.00 with its
 * tolerance); ./record-limits.test.ts checks it. */
const SIMPLIFIED_INVOICE_LIMIT = decimal("3000.00");

export interface VerifactuBackendOptions {
  /**
   * Used ONLY by `pendingCount` and `recordVoid`. `recordSale` is handed its caller's instant and
   * must not read the clock a second time.
   */
  clock: TrustedClock;
  /** The connection `pendingCount` queries against — the one `FiscalBackend` method with no `tx`
   * parameter at all, so it cannot participate in a caller's transaction. */
  db: Database;
  /** Which QR validation host to build `verificationUrl`-shaped URLs against. Defaults to
   * `"production"`. */
  environment?: Environment;
  /**
   * Which DEPLOYMENT this backend is generating registros for, stamped onto every registro's own
   * `entorno` so `drain` can refuse to submit a record generated for the other deployment. Not the
   * `environment` above, which picks a QR validation host. REQUIRED: a default would silently
   * mis-stamp every registro from a host that forgot to set it.
   */
  deploymentEnvironment: Entorno;
  /** ./slot.ts passes the producer read from the settings; with none given, the taxpayer is named. */
  identity?: SoftwareIdentity;
}

/** The columns `recordVoid` reads off the alta it voids. */
type OriginalAlta = Pick<
  RegistroRow,
  "source" | "device_id" | "id_emisor_factura" | "num_serie_factura" | "fecha_expedicion_factura"
>;

/**
 * The columns `recordCorrection` reads off a sale's newest alta, whether the sale replaces an
 * invoice (`sales.replaces_original`), and what the sale corrects and restates.
 */
type OriginalAltaForCorrection = Pick<
  RegistroRow,
  | "id"
  | "id_emisor_factura"
  | "num_serie_factura"
  | "fecha_expedicion_factura"
  | "tipo_factura"
  | "tipo_rectificativa"
  | "destinatarios"
> & { replacement: boolean; correctsSaleId: unknown; restatesSaleId: unknown };

/** The sale's newest alta: the one no correction record (subsanación) of it fixes. */
async function newestAltaFor(
  tx: Transaction,
  saleId: SaleId,
): Promise<OriginalAltaForCorrection | undefined> {
  const { rows } = await tx.execute<Record<string, unknown>>(sql`
    select r.id, r.id_emisor_factura, r.num_serie_factura, r.fecha_expedicion_factura,
      r.tipo_factura, r.tipo_rectificativa, r.destinatarios, s.replaces_original,
      s.corrects_sale_id, s.restates_sale_id
    from verifactu_records r
    join sales s on s.id = r.sale_id
    where r.sale_id = ${saleId} and r.tipo_registro = 'alta'
      and not exists (
        select 1 from verifactu_records fix where fix.corrects_registro_id = r.id
      )
    limit 1
  `);
  const row = rows[0];
  if (row === undefined) return undefined;
  return {
    ...decodeRegistroRow(row),
    replacement: row["replaces_original"] === 1,
    correctsSaleId: row["corrects_sale_id"],
    restatesSaleId: row["restates_sale_id"],
  };
}

/**
 * Whether a sale other than `corrective` restates `saleId`, so `saleId` is no longer the latest
 * version of its invoice.
 */
async function restatedElsewhere(
  tx: Transaction,
  saleId: SaleId,
  corrective: SaleId,
): Promise<boolean> {
  const { rows } = await tx.execute(sql`
    select 1 from sales where restates_sale_id = ${saleId} and id <> ${corrective} limit 1
  `);
  return rows.length > 0;
}

/** The `correction_reason` stored on `saleId`'s row, `undefined` when there is no such row. */
async function storedCorrectionReason(tx: Transaction, saleId: SaleId): Promise<unknown> {
  const { rows } = await tx.execute<{ correction_reason: unknown }>(sql`
    select correction_reason from sales where id = ${saleId}
  `);
  return rows[0]?.correction_reason;
}

/**
 * `day` (`YYYY-MM-DD`) as the instant `formatDate` renders as that calendar day at `offsetMinutes`,
 * or `undefined` when it is the issue day itself, so only a different day is filed.
 */
export function fechaOperacionFor(
  day: string,
  issuedAt: Date,
  offsetMinutes: number,
): Date | undefined {
  if (toAeatDate(day) === formatDate(issuedAt, offsetMinutes)) return undefined;
  // The same offset cancellation as `recordVoid`'s `FechaExpedicionFacturaAnulada`.
  return new Date(Date.parse(`${day}T00:00:00Z`) - offsetMinutes * 60_000);
}

/**
 * Throws `fiscal.original_unanswered` while a version of the sale's receipt on a chain other than
 * `sifId` has no final answer from AEAT: queued, sending, stopped or held, or with no submission at
 * all (which no writer leaves). "Another chain" is another installation, as the drain's `originalSettled`
 * reads it: an earlier installation on this same box is another chain too.
 */
async function refuseUnansweredElsewhere(
  tx: Transaction,
  saleId: SaleId,
  sifId: string,
): Promise<void> {
  const { rows } = await tx.execute(sql`
    select 1 from verifactu_records r indexed by verifactu_records_sale_idx
    left join verifactu_submissions s on s.registro_id = r.id
    where r.sale_id = ${saleId} and r.tipo_registro = 'alta' and r.sif_id <> ${sifId}
      and coalesce(s.estado, '') not in ('aceptado', 'aceptado_con_errores', 'rechazado')
    limit 1
  `);
  if (rows.length > 0) throw new AppError("fiscal.original_unanswered", { saleId });
}

/**
 * The real Veri*Factu `FiscalBackend`. Every record method builds its registro through
 * `appendToChain`, which computes the huella and advances the chain head, then inserts a
 * `pendiente` `verifactu_submissions` row — all on the caller's transaction. Nothing here contacts AEAT.
 */
export class VerifactuBackend implements FiscalBackend {
  readonly id = BACKEND_ID;

  /**
   * Both fixed and never translated: the caption is AEAT's (its QR specification v0.5.0, §3) and
   * the legend is the law's (Orden HAC/1177/2024 art. 20.1.b).
   */
  readonly receiptQrText: ReceiptQrText = { caption: "QR tributario:", legend: "VERI*FACTU" };

  readonly simplifiedInvoiceLimit = SIMPLIFIED_INVOICE_LIMIT;
  readonly recipientNameMaxLength = NOMBRE_RAZON_MAX;

  private readonly db: Database;
  private readonly clock: TrustedClock;
  private readonly environment: Environment;
  private readonly deploymentEnvironment: Entorno;
  private readonly identity: SoftwareIdentity;

  constructor(options: VerifactuBackendOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.environment = options.environment ?? "production";
    this.deploymentEnvironment = options.deploymentEnvironment;
    this.identity = options.identity ?? { ...SOFTWARE_IDENTITY, producer: PRODUCER_PENDING };
  }

  assertRecordableAt(reading: { instant: Date; offsetMinutes: number }): void {
    refuseBeforeFirstIssueDate(reading);
  }

  async refuseNewIssuance(tx: Transaction, nodeId: NodeId): Promise<void> {
    await this.admitIssuance(tx, nodeId);
  }

  /** `refuseNewIssuance`, returning the chart it read so the append checks it without a reread. */
  private async admitIssuance(
    tx: Transaction,
    nodeId: NodeId,
  ): Promise<SignedMembershipDocument | null> {
    const chart = await refuseUnlessServingPrimary(tx, nodeId);
    await assertNoActiveConflict(tx, nodeId);
    return chart;
  }

  refuseNewRefund(tx: Transaction, nodeId: NodeId): Promise<void> {
    return assertNoActiveConflict(tx, nodeId);
  }

  refuseUntilRecordable(
    tx: Transaction,
    reading: { instant: Date; offsetMinutes: number },
  ): Promise<void> {
    return refuseUntilRecordable(tx, reading);
  }

  confirmClockStep(tx: Transaction, input: ClockStepRequest): Promise<ClockStepRecorded> {
    return confirmClockStep(tx, input);
  }

  latestClockStep(tx: Transaction): Promise<ClockStep | null> {
    return latestClockStep(tx);
  }

  recordHeads(tx: Transaction): Promise<Record<string, number>> {
    return chainHeads(tx);
  }

  latestRecord(
    tx: Transaction,
    nodeId: NodeId,
  ): Promise<{ position: number; saleId: SaleId } | null> {
    return latestRecord(tx, nodeId);
  }

  latestFutureDateRefusal(
    tx: Transaction,
    nodeId: string,
    abovePosition: number,
  ): Promise<FutureDateRefusal | null> {
    return latestFutureDateRefusal(tx, nodeId, abovePosition);
  }

  refusedCorrectionsDue(
    tx: Transaction,
    nodeId: NodeId,
    upToPosition: number,
  ): Promise<readonly string[]> {
    return refusedCorrectionsDue(tx, nodeId, upToPosition);
  }

  async authorityHolds(tx: Transaction, saleId: SaleId, nodeId: NodeId) {
    return (await heldOf(tx, saleId, nodeId)).holds;
  }

  reissueRefusedCorrection(
    tx: Transaction,
    input: RefusedCorrectionInput,
  ): Promise<ReissuedCorrection | null> {
    const environment = this.deploymentEnvironment;
    return reissueRefusedCorrection(tx, this, { ...input, environment });
  }

  /**
   * Confirms — rather than performs — a node's Veri*Factu provisioning. The generic signature
   * carries no NIF and no `IdSistemaInformatico`, so it cannot mint a SIF identity; it reads back
   * what fiscal activation established, and `currentSif` throws
   * `sif.not_registered` when there is none.
   */
  async registerNode(tx: Transaction, nodeId: NodeId): Promise<NodeRegistration> {
    const sif = await currentSif(tx, nodeId);
    return {
      backend: this.id,
      nodeId,
      registrationId: `${sif.nif}/${sif.idSistemaInformatico}/${String(sif.numeroInstalacion)}`,
      registeredAt: sif.registradoEn,
    };
  }

  /**
   * Builds the registro via `appendToChain`, inserts it, advances the chain head, and inserts the
   * `verifactu_submissions` row as `pendiente`, all on the caller's own transaction — the atomicity
   * `packages/core`'s `recordSale` depends on.
   *
   * Reads NO clock of its own: `sale.issuedAt`/`sale.offsetMinutes` are the reading the caller
   * took for the sale row, so the sale and its fiscal record carry one instant.
   */
  async recordSale(
    tx: Transaction,
    sale: SaleForFiscalRecord,
    filing?: { operationDate?: string },
  ): Promise<FiscalRecordRef> {
    const chart = await this.admitIssuance(tx, sale.nodeId);
    const sif = await currentSif(tx, sale.nodeId);
    const taxpayer = await this.taxpayer(tx);

    const desglose = sale.vatBreakdown.map(toDetalleDesglose);
    const cuotaTotal = sumDecimals(sale.vatBreakdown.map((line) => line.tax));

    // Postal country does not determine the identifier type or its issuing country.
    const destinatarios =
      sale.counterparty !== null ? this.buildDestinatarios(sale.counterparty) : undefined;
    const handedDay =
      filing?.operationDate !== undefined && isCalendarDate(filing.operationDate)
        ? fechaOperacionFor(filing.operationDate, sale.issuedAt, sale.offsetMinutes)
        : undefined;
    // Only a strictly earlier day is filed: a later one fails AEAT's validation and would refuse the
    // sale. A later day's midnight falls after the issue instant; an earlier day's before it.
    const fechaOperacion =
      handedDay !== undefined && handedDay.getTime() < sale.issuedAt.getTime()
        ? handedDay
        : undefined;

    const input: Omit<AltaInput, "Encadenamiento"> = {
      IDEmisorFactura: sif.nif,
      NumSerieFactura: formatInvoiceNumber(sale.seriesCode, sale.invoiceNumber),
      FechaExpedicionFactura: sale.issuedAt,
      NombreRazonEmisor: taxpayer.legalName,
      TipoFactura: sale.counterparty === null ? "F2" : "F1",
      Destinatarios: destinatarios,
      ...(fechaOperacion !== undefined && { FechaOperacion: fechaOperacion }),
      DescripcionOperacion: sale.descriptionOfOperation,
      Desglose: desglose,
      CuotaTotal: cuotaTotal,
      ImporteTotal: sale.total,
      SistemaInformatico: this.buildSistemaInformatico(sif, {
        legalName: taxpayer.legalName,
        nif: sif.nif,
      }),
      generadoEn: sale.issuedAt,
      offsetMinutes: sale.offsetMinutes,
    };

    const appended = await appendToChain(
      tx,
      sale.nodeId,
      {
        tipo: "alta",
        saleId: sale.saleId,
        origin: sale.origin,
        entorno: this.deploymentEnvironment,
        input,
      },
      { sif, chart },
    );

    // Every column's default: `pendiente`, nothing sent.
    await queueSubmission(tx, { registroId: appended.id });

    return {
      backend: this.id,
      recordId: appended.id,
      state: "pending",
      issuedAt: sale.issuedAt,
      offsetMinutes: sale.offsetMinutes,
      verificationUrl: await this.qrPayloadFor(tx, appended.id),
    };
  }

  /**
   * Whether AEAT answered every record stored under the invoice's identity (each version of its
   * alta, and any anulación) with a refusal carrying a code other than `3000`, the code for
   * already holding a record under that identity.
   */
  private async refusedEveryRecordOf(
    tx: Transaction,
    invoice: Pick<
      OriginalAltaForCorrection,
      "id_emisor_factura" | "num_serie_factura" | "fecha_expedicion_factura"
    >,
  ): Promise<boolean> {
    const deliveries = await tx
      .select({
        estado: verifactuSubmissions.estado,
        codigoError: verifactuSubmissions.codigoError,
      })
      .from(verifactuRecords)
      .leftJoin(verifactuSubmissions, eq(verifactuSubmissions.registroId, verifactuRecords.id))
      .where(
        and(
          eq(verifactuRecords.idEmisorFactura, invoice.id_emisor_factura),
          eq(verifactuRecords.numSerieFactura, invoice.num_serie_factura),
          eq(verifactuRecords.fechaExpedicionFactura, invoice.fecha_expedicion_factura),
        ),
      );
    return deliveries.every(
      (delivery) =>
        delivery.estado === "rechazado" &&
        delivery.codigoError !== null &&
        delivery.codigoError !== "3000",
    );
  }

  /**
   * Derives the QR payload from the registro's own STORED columns, never from in-memory values, so
   * a reprint derives the same payload from what was persisted.
   */
  private async qrPayloadFor(tx: Transaction, registroId: string): Promise<string> {
    const { rows } = await tx.execute<Record<string, unknown>>(sql`
      select * from verifactu_records where id = ${registroId}
    `);
    const row = rows[0];
    /* v8 ignore start */
    if (row === undefined) {
      // Structurally unreachable: `registroId` is the id `appendToChain` just returned from its
      // own successful insert, on this same transaction.
      throw new Error(`VerifactuBackend: no registro found for ${registroId}`);
    }
    /* v8 ignore stop */
    // Only ever called with the id of an alta this class just inserted.
    return buildQrPayload(
      fromRegistroRow(decodeRegistroRow<RegistroRow>(row)) as RegistroAlta,
      this.environment,
    );
  }

  /** Read the sale's original alta so a receipt repeats its filed issuer, QR and exact VAT amounts.
   * Later void records share the sale id but do not replace those original document facts. */
  async filedReceiptFor(tx: Transaction, saleId: SaleId): Promise<FiledReceipt | undefined> {
    const { rows } = await tx.execute<Record<string, unknown>>(sql`
      select *
      from verifactu_records indexed by verifactu_records_sale_idx
      where sale_id = ${saleId} and tipo_registro = 'alta'
        and corrects_registro_id is null
      limit 1
    `);
    const raw = rows[0];
    if (raw === undefined) {
      return undefined;
    }
    const row = decodeRegistroRow<RegistroRow>(raw);

    const verificationUrl = buildQrPayload(fromRegistroRow(row) as RegistroAlta, this.environment);

    // Inverts the `vatBreakdown` → `Desglose` mapping the record methods write. Every alta filed
    // today is an S1 line with base, rate and cuota present and no recargo, hence the casts; a
    // future exempt or recargo line extends this beside the write side that produces it.
    const desglose = row.desglose as RegistroAlta["Desglose"];
    const vatBreakdown: VatBreakdownLine[] = desglose.map((detalle) => ({
      rate: decimal(detalle.TipoImpositivo as string),
      base: decimal(detalle.BaseImponibleOimporteNoSujeto),
      tax: decimal(detalle.CuotaRepercutida as string),
    }));

    return {
      verificationUrl,
      vatBreakdown,
      issuer: { legalName: row.nombre_razon_emisor, taxId: row.id_emisor_factura },
    };
  }

  /** The newest alta by insertion, never an anulación: a subsanación is inserted after the alta it
   * corrects, whatever its secuencia. */
  async filedOperationDescription(tx: Transaction, saleId: SaleId): Promise<string | undefined> {
    const { rows } = await tx.execute<{ descripcion_operacion: string | null }>(sql`
      select descripcion_operacion
      from verifactu_records indexed by verifactu_records_sale_idx
      where sale_id = ${saleId} and tipo_registro = 'alta'
      order by rowid desc
      limit 1
    `);
    return rows[0]?.descripcion_operacion ?? undefined;
  }

  async invoiceEvidenceFor(
    tx: Transaction,
    saleId: SaleId,
  ): Promise<FiledInvoiceEvidence | undefined> {
    return readDeviceReceiptEvidence(tx, saleId);
  }

  correctionAdmissionFor(tx: Transaction, saleId: SaleId): Promise<CorrectionAdmission> {
    return correctionAdmissionFor(tx, saleId);
  }

  creditAdmissionFor(tx: Transaction, saleId: SaleId): Promise<CreditAdmission> {
    return creditAdmissionFor(tx, saleId);
  }

  recordCredit(
    tx: Transaction,
    sale: SaleForFiscalRecord,
    credit: { creditedSaleId: SaleId; operationDate?: string },
  ): Promise<FiscalRecordRef> {
    return recordCredit(tx, sale, credit, (t, s, filing) => this.recordSale(t, s, filing));
  }

  hasReturnedInvoices(tx: Transaction, saleId?: SaleId) {
    return hasReturnedInvoices(tx, saleId);
  }

  returnedInvoices(tx: Transaction, page: Parameters<typeof returnedInvoices>[1]) {
    return returnedInvoices(tx, page);
  }

  filedFiguresFor(
    tx: Transaction,
    saleIds: readonly SaleId[],
  ): Promise<ReadonlyMap<SaleId, FiledFigures>> {
    return filedFiguresFor(tx, saleIds);
  }

  /** Voids a previously recorded sale by appending an anulación referencing its identity. */
  async recordVoid(
    tx: Transaction,
    saleId: SaleId,
    reason: string,
    issuingNodeId: NodeId,
  ): Promise<FiscalRecordRef> {
    // AEAT's `RegistroAnulacion` has no free-text field, so `reason` is not filed.
    void reason;

    const { rows } = await tx.execute<OriginalAlta>(sql`
      select source, device_id, id_emisor_factura, num_serie_factura,
        fecha_expedicion_factura
      from verifactu_records indexed by verifactu_records_sale_idx
      where sale_id = ${saleId} and tipo_registro = 'alta'
        and corrects_registro_id is null
      limit 1
    `);
    const original = rows[0];
    if (original === undefined) {
      throw new AppError("fiscal.sale_not_recorded", { saleId });
    }
    // The anulación extends the ISSUING box's chain, under that box's SIF, and inherits the
    // original's origin and invoice identity.
    const origin = readSaleOrigin(original.source, original.device_id);
    const chart = await this.admitIssuance(tx, issuingNodeId);
    const sif = await currentSif(tx, issuingNodeId);

    // Another chain's receipt still waiting on AEAT can end held, and a cancellation of a held
    // receipt stops every later record here (docs/superpowers/plans/2026-11-25-cancel-unserved.md §2).
    await refuseUnansweredElsewhere(tx, saleId, sif.id);
    const { rows: refused } = await tx.execute(
      sql`select 1 where ${currentAltaRefused({
        idEmisorFactura: original.id_emisor_factura,
        numSerieFactura: original.num_serie_factura,
        fechaExpedicionFactura: original.fecha_expedicion_factura,
      })}`,
    );
    if (refused.length > 0) throw new AppError("fiscal.original_refused", { saleId });
    const taxpayer = await this.taxpayer(tx);
    const now = (await prepareIssueClock(tx, { nodeId: issuingNodeId }, this.clock)).now();

    const input: Omit<AnulacionInput, "Encadenamiento"> = {
      IDEmisorFacturaAnulada: original.id_emisor_factura,
      NumSerieFacturaAnulada: original.num_serie_factura,
      // The original's stored calendar day, reconstructed EXACTLY for any offset `formatDate`
      // accepts. The `date` column dropped the offset that produced it, and the record builder
      // renders this Date shifted by `offsetMinutes` — which must be `now.offsetMinutes` for
      // `FechaHoraHusoGenRegistro`. Anchoring at midnight UTC minus that same shift cancels it.
      FechaExpedicionFacturaAnulada: new Date(
        Date.parse(`${original.fecha_expedicion_factura}T00:00:00Z`) - now.offsetMinutes * 60_000,
      ),
      SistemaInformatico: this.buildSistemaInformatico(sif, {
        legalName: taxpayer.legalName,
        nif: sif.nif,
      }),
      generadoEn: now.instant,
      offsetMinutes: now.offsetMinutes,
    };

    const appended = await appendToChain(
      tx,
      issuingNodeId,
      {
        tipo: "anulacion",
        saleId,
        origin,
        entorno: this.deploymentEnvironment,
        nombreRazonEmisor: taxpayer.legalName,
        input,
      },
      { sif, chart },
    );

    await queueSubmission(tx, { registroId: appended.id });

    return {
      backend: this.id,
      recordId: appended.id,
      state: "pending",
      issuedAt: now.instant,
      offsetMinutes: now.offsetMinutes,
    };
  }

  async recordCorrection(
    tx: Transaction,
    sale: SaleForFiscalRecord,
    correction: CorrectionRequest,
  ): Promise<FiscalRecordRef> {
    const { operationDate, restatement } = correction;
    refuseMalformedOperationDate(operationDate);
    const chart = await this.admitIssuance(tx, sale.nodeId);
    // The type comes from the invoice corrected; the record names `named`.
    const original = await newestAltaFor(tx, correction.correctsSaleId);
    if (original === undefined) {
      throw new AppError("fiscal.sale_not_recorded", { saleId: correction.correctsSaleId });
    }
    const refused = {
      saleId: correction.correctsSaleId,
      // Non-null on every alta; only an anulación stores NULL.
      tipoFactura: original.tipo_factura as string,
    };
    const namedSaleId = correction.rectifiesSaleId ?? correction.correctsSaleId;
    const named =
      namedSaleId === correction.correctsSaleId ? original : await newestAltaFor(tx, namedSaleId);
    if (named === undefined) {
      throw new AppError("fiscal.sale_not_recorded", { saleId: namedSaleId });
    }
    const repeats = correction.repeats !== undefined;
    if (correction.repeats !== undefined) {
      const repeated = await newestAltaFor(tx, correction.repeats);
      if (repeated === undefined || !(await this.refusedEveryRecordOf(tx, repeated)))
        throw new AppError("fiscal.correction_unsupported", refused);
    }
    if (
      !repeats &&
      namedSaleId !== correction.correctsSaleId &&
      (named.restatesSaleId === null || named.correctsSaleId !== correction.correctsSaleId)
    ) {
      throw new AppError("fiscal.correction_unsupported", {
        ...refused,
        reason: "named_version_unrelated",
      });
    }
    // A replacement names the refused original it replaces, not that invoice's latest version.
    if (
      !repeats &&
      !(correction.replaces === true && namedSaleId === correction.correctsSaleId) &&
      (await restatedElsewhere(tx, namedSaleId, sale.saleId))
    ) {
      throw new AppError("fiscal.correction_unsupported", {
        ...refused,
        reason: "named_version_superseded",
      });
    }
    // A full invoice's replacement names its customer and a simplified one's names none.
    const replacesFull = original.tipo_factura === "F1" && sale.counterparty !== null;
    const replacesSimplified = original.tipo_factura === "F2" && sale.counterparty === null;
    // A replacement files the sale's full amounts with nothing rectified, which is right only if
    // AEAT holds no record of the original. This checks only what Waitron stored: every record
    // it filed under the original's identity was refused, none with `3000`.
    const replacesRefused =
      correction.replaces === true &&
      (replacesFull || replacesSimplified) &&
      (await this.refusedEveryRecordOf(tx, original));
    const byDifferences =
      correction.replaces === true
        ? undefined
        : correctionRecordType(original, sale.counterparty !== null, correction.reason);
    if (correction.replaces === true ? !replacesRefused : byDifferences === undefined) {
      throw new AppError("fiscal.correction_unsupported", {
        ...refused,
        ...(correction.replaces === true ? { replaces: true as const } : {}),
      });
    }
    // The record type follows the reason, so it must be the one stored on the corrective's sale.
    if ((await storedCorrectionReason(tx, sale.saleId)) !== correction.reason) {
      throw new AppError("fiscal.correction_unsupported", {
        ...refused,
        reason: "reason_differs_from_sale",
      });
    }
    let putRight: readonly { id: string }[] = [];
    const change = { total: sale.total, vatBreakdown: [...sale.vatBreakdown] };
    const restated =
      restatement === undefined
        ? undefined
        : repeats
          ? restatementFields(restatement, change, refused)
          : await restatementFor(tx, namedSaleId, restatement, change, refused);
    // Where AEAT holds nothing of the invoice, a fix of its customer, or a correction issued again,
    // replaces nothing and puts every refusal right.
    if (restated !== undefined && (repeats || correction.customerChange === true)) {
      const { holds, refused: ended } = await heldOf(tx, correction.correctsSaleId, sale.nodeId);
      if (holds === "nothing") {
        restated.ImporteRectificacion = { BaseRectificada: "0.00", CuotaRectificada: "0.00" };
        // The remedy that repeats a correction ends its case itself.
        putRight = ended.filter((row) => row.sale !== correction.repeats);
      }
    }

    const sif = await currentSif(tx, sale.nodeId);
    const taxpayer = await this.taxpayer(tx);

    const desglose = sale.vatBreakdown.map(toDetalleDesglose);
    const cuotaTotal = sumDecimals(sale.vatBreakdown.map((line) => line.tax));
    const fechaOperacion =
      operationDate !== undefined
        ? fechaOperacionFor(operationDate, sale.issuedAt, sale.offsetMinutes)
        : undefined;

    const input: Omit<AltaInput, "Encadenamiento"> = {
      IDEmisorFactura: sif.nif,
      // The corrective's OWN new number and date: a rectificativa is a new invoice.
      NumSerieFactura: formatInvoiceNumber(sale.seriesCode, sale.invoiceNumber),
      FechaExpedicionFactura: sale.issuedAt,
      NombreRazonEmisor: taxpayer.legalName,
      TipoFactura: byDifferences ?? (replacesFull ? "R4" : "R5"),
      TipoRectificativa: replacesRefused ? "S" : "I",
      FacturasRectificadas: [
        {
          IDEmisorFactura: named.id_emisor_factura,
          NumSerieFactura: named.num_serie_factura,
          // The same offset cancellation as `recordVoid`'s `FechaExpedicionFacturaAnulada`.
          FechaExpedicionFactura: new Date(
            Date.parse(`${named.fecha_expedicion_factura}T00:00:00Z`) - sale.offsetMinutes * 60_000,
          ),
        },
      ],
      // Zero: AEAT refused every record of the original filed from here (see `replacesRefused`).
      ...(replacesRefused && {
        ImporteRectificacion: { BaseRectificada: "0.00", CuotaRectificada: "0.00" },
      }),
      ...(fechaOperacion !== undefined && { FechaOperacion: fechaOperacion }),
      DescripcionOperacion: sale.descriptionOfOperation,
      ...this.correctiveDestinatarios(
        correction.customerChange === true || repeats ? sale.counterparty : null,
        byDifferences === "R1" || byDifferences === "R4"
          ? named
          : replacesRefused && replacesFull
            ? original
            : undefined,
      ),
      Desglose: desglose,
      CuotaTotal: cuotaTotal,
      ImporteTotal: sale.total,
      ...restated,
      SistemaInformatico: this.buildSistemaInformatico(sif, {
        legalName: taxpayer.legalName,
        nif: sif.nif,
      }),
      generadoEn: sale.issuedAt,
      offsetMinutes: sale.offsetMinutes,
    };

    const appended = await appendToChain(
      tx,
      sale.nodeId,
      {
        tipo: "alta",
        saleId: sale.saleId,
        origin: sale.origin,
        entorno: this.deploymentEnvironment,
        input,
      },
      { sif, chart },
    );

    await queueSubmission(tx, { registroId: appended.id });
    await closeRefusedCases(tx, putRight, appended.id, sale.issuedAt);

    return {
      backend: this.id,
      recordId: appended.id,
      state: "pending",
      issuedAt: sale.issuedAt,
      offsetMinutes: sale.offsetMinutes,
      verificationUrl: await this.qrPayloadFor(tx, appended.id),
    };
  }

  /** Delegates to `verifyChain` (art. 7.i), on the node whose chain the caller is about to extend. */
  async checkIntegrity(tx: Transaction, nodeId: NodeId): Promise<IntegrityReport> {
    return verifyChain(tx, nodeId);
  }

  async checkFilingIdentity(
    tx: Transaction,
    nodeId: NodeId,
    note?: IdentityChangeNote | null,
  ): Promise<NotedIdentityChange | undefined> {
    const answer = await refuseProducerChange(
      tx,
      nodeId,
      this.identity,
      this.deploymentEnvironment,
      note,
    );
    if (answer === "pending") return { pending: true };
    // Neither refused nor pending, so nothing is left to open.
    const { producer } = this.identity;
    const named =
      note &&
      typeof producer === "object" &&
      "nif" in producer &&
      notedForRunning(note, producer.nif);
    return named ? { leftover: true } : undefined;
  }

  /** Opens its own transactions: see `openIdentityChange`. */
  openIdentityChange(
    nodeId: NodeId,
    note: IdentityChangeNote,
    secondClock: SecondClock,
    mayOpen: (tx: Transaction) => Promise<boolean>,
  ): Promise<IdentityChangeOutcome> {
    return openIdentityChange(
      this.db,
      { identity: this.identity, environment: this.deploymentEnvironment },
      nodeId,
      note,
      secondClock,
      mayOpen,
    );
  }

  /**
   * How many of this node's records AEAT has not yet confirmed — the art. 16.4 unsent count. Opens
   * its OWN transaction because it takes no caller transaction.
   */
  async pendingCount(nodeId: NodeId): Promise<number> {
    return withTransaction(this.db, async (tx) => {
      const rows = await tx.execute<{ count: number }>(sql`
        select count(*) as count
        from verifactu_submissions e
        join verifactu_records r on r.id = e.registro_id
        where r.node_id = ${nodeId} and e.estado = 'pendiente'
      `);
      return rows.rows[0]!.count;
    });
  }

  /**
   * A full invoice's corrective names the customer AEAT was sent for `filed`, the version it names
   * (or, for a replacement, the original), as stored rather than rebuilt from today's columns; a
   * correction of the customer's details, or a replacement filed after one, names `changed`.
   */
  private correctiveDestinatarios(
    changed: Counterparty | null,
    filed: Pick<RegistroRow, "destinatarios"> | undefined,
  ): Pick<AltaInput, "Destinatarios"> {
    if (changed !== null) return { Destinatarios: this.buildDestinatarios(changed) };
    return filed?.destinatarios == null ? {} : { Destinatarios: filed.destinatarios };
  }

  private buildDestinatarios(counterparty: Counterparty): { IDDestinatario: Destinatario[] } {
    const checked = recipientIdentifierResult(counterparty);
    if (!checked.valid) {
      if (
        counterparty.countryCode !== "ES" &&
        !("identifierType" in counterparty) &&
        !("identifierCountryCode" in counterparty)
      ) {
        throw new AppError("fiscal.foreign_recipient_unsupported", {
          countryCode: counterparty.countryCode,
        });
      }
      throw new AppError("fiscal.record_invalid", {
        fields: [checked.field],
        codes: ["RECIPIENT_IDENTIFIER_INVALID"],
      });
    }
    const identity = checked.value;
    if (identity.identifierType === undefined || identity.identifierType === "tax-number") {
      return { IDDestinatario: [{ NombreRazon: counterparty.legalName, NIF: identity.taxId }] };
    }
    const idTypes = {
      "vat-number": "02",
      passport: "03",
      "residence-country-id": "04",
      "residence-certificate": "05",
      "other-document": "06",
    } as const;
    return {
      IDDestinatario: [
        {
          NombreRazon: counterparty.legalName,
          IDOtro: {
            CodigoPais: identity.identifierCountryCode!,
            IDType: idTypes[identity.identifierType],
            ID: identity.taxId,
          },
        },
      ],
    };
  }

  private buildSistemaInformatico(
    sif: SifRegistration,
    taxpayer: { legalName: string; nif: string },
  ): SistemaInformatico {
    return {
      ...producerFields(this.identity, taxpayer),
      NombreSistemaInformatico: this.identity.name,
      IdSistemaInformatico: sif.idSistemaInformatico,
      Version: softwareVersion(),
      NumeroInstalacion: filedInstallation(sif),
      TipoUsoPosibleSoloVerifactu: this.identity.onlyVerifactu,
      TipoUsoPosibleMultiOT: this.identity.multipleTaxpayersPossible,
      IndicadorMultiplesOT: this.identity.multipleTaxpayersNow,
    };
  }

  /**
   * The one taxpayer row, for the `NombreRazonEmisor` every record carries. Read on each filing
   * rather than cached: a legal-name correction must reach the next record.
   *
   * An empty `taxpayer` table means a corrupt or half-provisioned database, so a plain `Error`
   * rather than a domain code. It must fail LOUDLY: filing under a blank or guessed issuer name is
   * unrepairable.
   */
  private async taxpayer(tx: Transaction): Promise<{ legalName: string }> {
    const row = await readTaxpayer(tx);
    if (row === null) {
      throw new Error(
        "taxpayer is empty: a venue cannot file a record with no taxpayer to file as",
      );
    }
    return row;
  }
}
