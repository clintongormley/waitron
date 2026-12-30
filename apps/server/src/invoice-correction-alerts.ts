import { alreadyBackSql } from "./closed-bill-money.js";
import { isDeviceConfig } from "./trading-context.js";
import { openAlert } from "./correction-incidents.js";
import { and, eq, sql } from "drizzle-orm";
import { markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  refunds,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { authorizeApproval } from "@waitron/identity";
import { codeOf } from "@waitron/server-kit";
import {
  AppError,
  jobOrigin,
  rawCentsToDecimal,
  saleId,
  type Decimal,
  type DeviceOrigin,
} from "@waitron/shared";
import {
  correctionSelection,
  readCorrectionLegs,
  readCorrectionRow,
} from "./invoice-correction-legs.js";
import { correctionFilingHeld } from "./correction-filing-hold.js";
import { recordFilingRefusal } from "./reopened-bill-settle.js";
import { reopenedOverpaid } from "./reopened-bill-money.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { approvalOfRefunds } from "./advance-reopening.js";
import { billOfAdvance } from "./bill-advances.js";
import { fileCorrectionIn, previewOrRefusal } from "./invoice-corrections.js";
import { paymentStaffId, storedActingConfig } from "./request-config.js";
import type { TenderRefundDeps } from "./tender-refunds.js";
import type { ActingConfig } from "./acting-person.js";
import { requireEconomicWrite } from "./trading-admission.js";
import "./errors.js";

const UNFINISHED_MS = 3_600_000;
const ORIGIN = jobOrigin("payment_check");

async function unfinishedChanges(db: Transaction, cutoff: string) {
  const completedSince = sql<string>`min(${refunds.completedAt})`;
  const due = await db
    .select({
      correction: invoiceCorrections,
      back: sql<string>`cast(sum(${refunds.appliedAmount}) as text)`,
      completedSince,
    })
    .from(invoiceCorrections)
    .innerJoin(
      invoiceCorrectionRefunds,
      eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrections.id),
    )
    .innerJoin(
      refunds,
      and(eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId), eq(refunds.state, "completed")),
    )
    .where(eq(invoiceCorrections.state, "open"))
    .groupBy(invoiceCorrections.id)
    .having(sql`${completedSince} < ${cutoff}`);
  const changes = [];
  for (const row of due) {
    const { id, originalSaleId } = row.correction;
    const [alert] = await openAlert(db, "invoice_correction.unfinished", originalSaleId);
    // Close files the correction. Its original amount can be just the first partial refund.
    const advance = await billOfAdvance(db, originalSaleId);
    if (
      advance &&
      (await isReopenedIn(db, null, advance.workingOrderId)) &&
      (await reopenedOverpaid(db, advance.workingOrderId)) === undefined
    ) {
      if (alert?.params.correctionId === id) changes.push({ ...row, clear: alert.id });
    } else if (!alert) changes.push({ ...row, clear: null });
  }
  return changes;
}

// Filing rechecks the bill balance because earlier refunds can cover the difference.
async function settledCorrections(db: Transaction): Promise<string[]> {
  const legs = (state: "completed" | "pending") => sql`from ${invoiceCorrectionRefunds} l
    join ${refunds} r on r.id = l.tender_refund_id and r.state = ${state}
    where l.invoice_correction_id = c.id`;
  const { rows } = await db.execute<{ id: string }>(sql`select c.id from ${invoiceCorrections} c
    where c.state = 'open'
      and not exists (select 1 ${legs("pending")})
      and (exists (select 1 ${legs("completed")}) or
        (c.source <> 'customer' and not exists (select 1 from invoice_correction_refunds l where l.invoice_correction_id = c.id)
         and c.gross <= ${alreadyBackSql(sql`c.original_sale_id`)}))
    order by c.created_at, c.id`);
  return rows.map((row) => row.id);
}

export async function sweepInvoiceCorrections(
  deps: TenderRefundDeps,
  now: Date,
  { fileSettled = true }: { fileSettled?: boolean } = {},
): Promise<void> {
  const failures: unknown[] = [];
  if (fileSettled)
    for (const correctionId of await settledCorrections(deps.db))
      if (!correctionFilingHeld(deps.db, correctionId))
        await fileCorrectionAutomatically(deps, correctionId, null).catch((error: unknown) => {
          failures.push(error);
        });
  await raiseUnfinished(deps, now);
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Automatic correction filing failed");
}

async function raiseUnfinished(deps: TenderRefundDeps, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - UNFINISHED_MS).toISOString();
  if ((await unfinishedChanges(deps.db, cutoff)).length === 0) return;
  await withTransaction(deps.db, async (tx) => {
    for (const due of await unfinishedChanges(tx, cutoff)) {
      if (due.clear !== null) {
        await markIncidentHandled(tx, { id: due.clear, personId: null, handledAt: now });
        continue;
      }
      await raiseCorrectionUnfinished(
        tx,
        due.correction,
        rawCentsToDecimal(due.back),
        due.completedSince,
        now,
      );
    }
  });
}

/** Raised once per ticket while unacknowledged, by the payment check alone. */
export function raiseCorrectionUnfinished(
  tx: Transaction,
  row: typeof invoiceCorrections.$inferSelect,
  moneyBack: Decimal,
  completedSince: string,
  now: Date,
): Promise<boolean> {
  return recordIncidentOnce(tx, {
    origin: ORIGIN,
    saleId: saleId(row.originalSaleId),
    error: new AppError("invoice_correction.unfinished", {
      correctionId: row.id,
      saleId: row.originalSaleId,
      moneyBack,
      completedSince,
    }),
    severity: "warning",
    detectedAt: now,
  });
}

/**
 * Files the open correction `correctionId` on its refunds' approval where that is enough
 * ({@link approvalOfRefunds}), else on its opening approval (`{ invoiceCorrectionId }`), under the
 * device or the Dashboard that opened it, once its refunds have given all its money back with none
 * pending; does nothing otherwise. Before trying, it checks that an opening approval's approver is still active
 * and holds `sale.rectify`, and that the filing is not refused for a reason Close could end the
 * correction over; while either fails it attempts no filing. Its corrective goes out as
 * `fileCorrectionIn` sends it for `askedAt`. A refusal, there or from the filing, files nothing,
 * raises `invoice_correction.filing_refused` once per ticket while it is open, and is not thrown.
 * True when this call filed it.
 */
export async function fileCorrectionAutomatically(
  deps: TenderRefundDeps,
  correctionId: string,
  /** The device of the person at a till waiting on this filing; null for the Dashboard or a
   * background pass. */
  askedAt: DeviceOrigin | null,
): Promise<boolean> {
  const row = await readCorrectionRow(deps.db, correctionId);
  const {
    money: { completed: paid, covered, kept, pendingRefundId },
    refunds: legs,
  } = await readCorrectionLegs(deps.db, correctionId);
  const completed = paid + (row.source === "customer" ? 0 : covered);
  if (row.state !== "open" || pendingRefundId !== null || completed < row.gross) return false;
  // Only the reopened bill's close may file its advance and bill corrections together.
  const advance = await billOfAdvance(deps.db, row.originalSaleId);
  const retry =
    row.source === "customer"
      ? legs.find(
          (leg) =>
            leg.source === "device" && leg.state === "completed" && leg.appliedAmount === row.gross,
        )
      : undefined;
  const cfg =
    row.source === "customer" && !retry
      ? { ...deps.cfg, origin: { source: "customer", deviceId: null } as const }
      : storedActingConfig(deps.cfg, retry ?? row);
  if (
    advance &&
    cfg.origin.source !== "customer" &&
    (await isReopenedIn(deps.db, null, advance.workingOrderId))
  )
    return false;
  let refusal: AppError | null;
  let filed = false;
  try {
    if (row.source !== "customer" && (await approvalOfRefunds(deps.db, row)) === undefined) {
      // invoice_corrections_actor_ck requires an approver for every staff request.
      await authorizeApproval(deps.db, { personId: row.authorizedBy!, permission: "sale.rectify" });
    }
    const filing = await previewOrRefusal(
      deps.db,
      deps.backend,
      cfg,
      row.originalSaleId,
      correctionSelection(row, completed),
    );
    refusal = "refusal" in filing && filing.closable ? filing.refusal : null;
    if (refusal === null)
      await withTransaction(deps.db, async (tx) => {
        if ((await readCorrectionRow(tx, correctionId)).state !== "open") return;
        await requireEconomicWrite(tx, cfg, deps.admission);
        await fileCorrectionIn(
          tx,
          deps,
          cfg,
          correctionId,
          (await approvalOfRefunds(tx, row)) ?? { invoiceCorrectionId: correctionId },
          retry ? paymentStaffId(retry) : null,
          askedAt,
        );
        filed = true;
      });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    refusal = error;
  }
  if (refusal === null) return filed;
  if (
    (await openAlert(deps.db, "invoice_correction.filing_refused", row.originalSaleId)).length > 0
  )
    return false;
  const refused = refusal;
  await withTransaction(deps.db, async (tx) => {
    if ((await readCorrectionRow(tx, correctionId)).state === "open")
      await recordFilingRefusal(tx, row, paid - kept, refused, deps.clock.now().instant);
  });
  return false;
}

/** {@link fileCorrectionAutomatically} once a refund toward the correction was answered, as `cfg`'s
 * device asks. A filing that throws is logged and left to the background pass, so the saved refund is
 * still answered. */
export function fileAfterRefund(
  deps: TenderRefundDeps,
  cfg: ActingConfig,
  correctionId: string,
  refundId: string,
): Promise<boolean> {
  const askedAt = isDeviceConfig(cfg) ? cfg.origin : null;
  return fileCorrectionAutomatically(deps, correctionId, askedAt).catch((error: unknown) => {
    deps.log?.("error", "invoice_correction.automatic_filing_failed", {
      correctionId,
      refundId,
      errorCode: codeOf(error),
    });
    return false;
  });
}
