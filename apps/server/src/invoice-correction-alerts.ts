import { readPaymentRows } from "./bill-payment-rows.js";
import { hasBookingPayment } from "./bill-payment-method.js";
import { isDeviceConfig } from "./trading-context.js";
import { openAlert } from "./correction-incidents.js";
import { and, eq, notExists, sql } from "drizzle-orm";
import { recordIncidentOnce } from "@waitron/core";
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
import { recordFilingRefusal, settleReopenedBill } from "./reopened-bill-settle.js";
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

/** Open corrections whose earliest completed refund is before `cutoff` and whose ticket has no
 * unhandled unfinished alert yet, each with the money its completed refunds gave back, as raw
 * cents text, and that earliest completion. */
function dueCorrections(db: Transaction, cutoff: string) {
  const completedSince = sql<string>`min(${refunds.completedAt})`;
  return db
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
    .where(
      and(
        eq(invoiceCorrections.state, "open"),
        notExists(
          openAlert(db, "invoice_correction.unfinished", invoiceCorrections.originalSaleId),
        ),
      ),
    )
    .groupBy(invoiceCorrections.id)
    .having(sql`${completedSince} < ${cutoff}`);
}

/** Open corrections whose completed refunds add up to at least their amount, none pending. */
async function settledCorrections(db: Transaction): Promise<string[]> {
  const legs = (state: "completed" | "pending") => sql`from ${invoiceCorrectionRefunds} l
    join ${refunds} r on r.id = l.tender_refund_id and r.state = ${state}
    where l.invoice_correction_id = c.id`;
  const { rows } = await db.execute<{ id: string }>(sql`select c.id from ${invoiceCorrections} c
    where c.state = 'open'
      and not exists (select 1 ${legs("pending")})
      and c.gross <= (select coalesce(sum(r.applied_amount), 0) ${legs("completed")})
    order by c.created_at, c.id`);
  return rows.map((row) => row.id);
}

/**
 * Files, when `fileSettled`, every open correction whose money is all back
 * (`fileCorrectionAutomatically`), except one a person's request holds (`holdCorrectionFiling`),
 * which the request files or a later pass does; then raises `invoice_correction.unfinished` for every open
 * correction whose earliest completed refund is over an hour old and whose ticket's alert is not
 * already open. The first reads run outside the write lock, so a pass with no correction to file
 * or retry and no alert to raise holds up no sale; the write transaction reads again, so a
 * correction filed in between raises nothing. A correction whose filing throws something other than
 * a refusal leaves the others to be filed and alerted, and is thrown after them.
 */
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
  if ((await dueCorrections(deps.db, cutoff)).length === 0) return;
  await withTransaction(deps.db, async (tx) => {
    for (const due of await dueCorrections(tx, cutoff))
      await raiseCorrectionUnfinished(
        tx,
        due.correction,
        rawCentsToDecimal(due.back),
        due.completedSince,
        now,
      );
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
    money: { completed, kept, pendingRefundId },
    refunds: legs,
  } = await readCorrectionLegs(deps.db, correctionId);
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
  ) {
    if (!isDeviceConfig(cfg)) return false;
    return withTransaction(deps.db, async (tx) => {
      if (
        (await readCorrectionRow(tx, correctionId)).state !== "open" ||
        !(await isReopenedIn(tx, null, advance.workingOrderId))
      )
        return false;
      const { rows } = await readPaymentRows(tx, [advance.workingOrderId]);
      if (!hasBookingPayment(rows)) return false;
      const result = await settleReopenedBill(
        tx,
        deps,
        cfg,
        advance.workingOrderId,
        paymentStaffId(row),
        {
          unattended: true,
        },
      );
      return result.closedReopened === true;
    });
  }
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
      await recordFilingRefusal(tx, row, completed - kept, refused, deps.clock.now().instant);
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
