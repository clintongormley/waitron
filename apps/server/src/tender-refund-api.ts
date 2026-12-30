import { checkBeforeRefund } from "./counted-refunds.js";
import { profileAllows } from "@waitron/layouts";
import type { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { refunds, receiptReprints, withTransaction, type Transaction } from "@waitron/db";
import type { PinThrottle, Override } from "@waitron/identity";
import { codeOf, createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { AppError, centsToDecimal, isUuid, saleId as brandSaleId } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { asObject } from "./bill-payments-api.js";
import { refundProvidersOf } from "./bill-refunds.js";
import { failedRefundReturned } from "./closed-bill-money.js";
import { holdCorrectionFiling } from "./correction-filing-hold.js";
import { assertDeviceCapability } from "./device-session.js";
import { fileCorrectionAutomatically } from "./invoice-correction-alerts.js";
import { correctionSaleOf } from "./sale-payments.js";
import type { Logger } from "./logger.js";
import { requestCfg } from "./request-config.js";
import {
  checkAccess,
  tenderToRefund,
  withTenderRefundAuthorization,
} from "./tender-refund-authorization.js";
import { readSaleRefundableTenders } from "./correction-refundable-tenders.js";
import { correctionOfLeg } from "./tender-refund-reservation.js";
import { refundSettledTender, toTenderRefundView } from "./tender-refunds.js";
import {
  claimTenderRefund,
  resolveClaimedTenderRefund,
  tenderRefundIsLive,
} from "./tender-refund-sends.js";
import type { TenderRefundAnswer, TenderRefundRequest } from "./tender-refund-types.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import { STATUS } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { enqueuePrintJob } from "@waitron/printing";
import { resolveReceiptPrinter } from "./receipt-print.js";
import {
  readTenderRefundAcknowledgment,
  formatTenderRefundAcknowledgment,
} from "./tender-refund-receipt.js";
import type { PrintJobDocument } from "./print-job-document.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
import "./errors.js";

export function pathId(value: string, kind: "sale" | "refund"): string {
  if (!isUuid(value))
    throw kind === "sale"
      ? new AppError("sale.not_found", { saleId: value })
      : new AppError("tender.refund_not_found", { refundId: value });
  return value.toLowerCase();
}

async function readRefund(tx: Transaction, id: string) {
  const [row] = await tx.select().from(refunds).where(eq(refunds.id, id));
  if (row === undefined || row.saleId === null || row.tenderId === null)
    throw new AppError("tender.refund_not_found", { refundId: id });
  return { ...row, saleId: row.saleId, tenderId: row.tenderId };
}
export function overrideOf(body: Record<string, unknown>): Override | undefined {
  if (body.override === null) throw invalid("override");
  return parseOverrideField(body.override);
}
function parseRequest(body: Record<string, unknown>): TenderRefundRequest {
  const strings = ["submissionId", "tenderId", "appliedAmount", "tipAmount", "reason"] as const;
  for (const field of strings) if (typeof body[field] !== "string") throw invalid(field);
  if (body.manualConfirmed !== undefined && typeof body.manualConfirmed !== "boolean")
    throw invalid("manualConfirmed");
  if (body.cancellationIds !== undefined) throw invalid("cancellationIds");
  const correctionId = body.invoiceCorrectionId;
  if (correctionId !== undefined && (typeof correctionId !== "string" || !isUuid(correctionId)))
    throw invalid("invoiceCorrectionId");
  return {
    submissionId: body.submissionId as string,
    tenderId: body.tenderId as string,
    appliedAmount: body.appliedAmount as string,
    tipAmount: body.tipAmount as string,
    reason: body.reason as string,
    ...(body.manualConfirmed === undefined
      ? {}
      : { manualConfirmed: body.manualConfirmed as boolean }),
    ...(correctionId === undefined
      ? {}
      : {
          invoiceCorrection: {
            id: correctionId,
            requestId: body.submissionId as string,
          },
        }),
    override: overrideOf(body),
  };
}

export function mountTenderRefundApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
): void {
  const run = createErrorBoundary(
    {
      ...STATUS,
      "sale.not_found": 404,
      "tender.refund_not_found": 404,
      "submission.id_reused": 409,
      "tender.refund_in_progress": 409,
      "tender.refund_exceeds_payment": 409,
      "tender.refund_exceeds_cancelled": 409,
      "tender.refund_needs_correction": 409,
      "sale.correction_not_admitted": 409,
      "invoice_correction.refund_pending": 409,
      "tender.refund_of_advance": 409,
      "tender.refund_unavailable": 409,
      "tender.refunded_on_another_box": 409,
      "invoice_correction.already_open": 409,
      "invoice_correction.not_found": 404,
      "invoice_correction.not_open": 409,
      "invoice_correction.leg_too_large": 409,
      "invoice_correction.own_money_left": 409,
      "invoice_correction.advance_money_left": 409,
      "invoice_correction.cash_route_only": 409,
    },
    "tender_refund.failed",
  );
  const commandDeps = {
    db: deps.db,
    backend: deps.backend,
    admission: deps.admission,
    cfg: deps.cfg,
    clock: deps.clock,
    attendance: deps.attendance,
    refundProviderFor: refundProvidersOf({
      simulator: deps.refundSimulator ?? deps.cardProvider,
      pool: deps.pool,
    }),
    clockUnconfirmed: deps.clockUnconfirmed,
    invoiceEmailAvailable: deps.invoiceEmailAvailable,
    log,
  };
  app.get("/api/transactions/:saleId/refundable-tenders", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const opened = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const result = await withTransaction(deps.db, async (tx) => {
        const id = await correctionSaleOf(tx, opened);
        await checkAccess(tx, session, id);
        const correctionId = c.req.query("invoiceCorrectionId");
        const rows = await readSaleRefundableTenders(tx, id, correctionId);
        if (!correctionId || !rows.some((row) => row.method === "card")) return rows;
        if (profileAllows(session.device, "open-cash-drawer")) return rows;
        return rows.map((row) =>
          row.method === "card" ? { ...row, cashInsteadBlocked: true } : row,
        );
      });
      return c.json(result);
    }),
  );
  app.post("/api/transactions/:saleId/refunds", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const cfg = requestCfg(deps.cfg, session),
        opened = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const req = parseRequest(asObject(await readRawJsonBody<unknown>(c)));
      // A receipt's full invoice never changes (`sale_reissues` is append-only), so it is read in
      // a transaction of its own.
      const { id, stored } = await withTransaction(deps.db, async (tx) => {
        const sale = await correctionSaleOf(tx, opened);
        await checkAccess(tx, session, sale);
        const stored = tx
          .select({ id: refunds.id })
          .from(refunds)
          .where(and(eq(refunds.saleId, sale), eq(refunds.submissionId, req.submissionId)))
          .get();
        return { id: sale, stored };
      });
      let recheckCard;
      if (!stored) {
        const tender = await tenderToRefund(deps.db, id, req.tenderId);
        const card = tender?.kind === "reader-card";
        if (tender?.kind !== "hand-keyed-card" || !req.manualConfirmed)
          recheckCard = await checkBeforeRefund(commandDeps, { saleId: id }, card);
      }
      return c.json(
        await refundSettledTender({ ...commandDeps, recheckCard }, cfg, id, req, {
          personId: session.personId,
          sessionId: session.sessionId,
          attempts: overridePinAttempts(pinThrottle, session.deviceId),
        }),
      );
    }),
  );
  app.get("/api/tender-refunds/:refundId", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const id = pathId(c.req.param("refundId"), "refund");
      const result = await withTransaction(deps.db, async (tx) => {
        const row = await readRefund(tx, id);
        await checkAccess(tx, session, row.saleId);
        return { ...toTenderRefundView(row), ...failedRefundReturned(tx, row) };
      });
      return c.json(result);
    }),
  );
  app.get("/api/tender-refunds/:refundId/receipt", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const id = pathId(c.req.param("refundId"), "refund");
      const { acknowledgment } = await withTransaction(deps.db, (tx) =>
        readTenderRefundAcknowledgment(deps.backend, tx, id, (parent) =>
          checkAccess(tx, session, parent),
        ),
      );
      return c.json(acknowledgment);
    }),
  );
  app.post("/api/tender-refunds/:refundId/reprint", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertDeviceCapability(deps, c, "print-receipt", "reprint", session.device);
      await assertRequestDevice(deps, c, session);
      const cfg = requestCfg(deps.cfg, session),
        id = pathId(c.req.param("refundId"), "refund");
      const body = asObject(await readRawJsonBody<unknown>(c));
      const { language } = body;
      if (language !== undefined && typeof language !== "string")
        throw new AppError("management.request_invalid", { field: "language" });
      await withTransaction(deps.db, async (tx) => {
        const { acknowledgment, locale } = await readTenderRefundAcknowledgment(
          deps.backend,
          tx,
          id,
          (parent) => checkAccess(tx, session, parent),
        );
        if (
          language !== undefined &&
          language !== locale &&
          !(await readOfferedReceiptLanguages(tx)).includes(language)
        )
          throw new AppError("management.request_invalid", { field: "language" });
        if (acknowledgment.printQueued) return;
        const printer = await resolveReceiptPrinter(tx, cfg.origin);
        if (printer === undefined) throw new AppError("receipt.no_printer", {});
        const reprintDocument: PrintJobDocument = {
          version: 1,
          builder: "tender_refund",
          input: acknowledgment,
          language: language ?? locale,
        };
        const payload = formatTenderRefundAcknowledgment(
          acknowledgment,
          reprintDocument.language,
          printer,
        );
        const job = await enqueuePrintJob(tx, printer.id, payload, null, {
          tenderRefundId: id,
          reprintDocument,
        });
        if (acknowledgment.parent === "sale")
          await tx.insert(receiptReprints).values({
            saleId: acknowledgment.refund.saleId,
            printJobId: job.jobId,
            personId: session.personId,
          });
      });
      return c.body(null, 200);
    }),
  );
  app.post("/api/tender-refunds/:refundId/retry", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const cfg = requestCfg(deps.cfg, session),
        id = pathId(c.req.param("refundId"), "refund");
      const override = overrideOf(asObject(await readRawJsonBody<unknown>(c)));
      const row = await withTransaction(deps.db, async (tx) => {
        const found = await readRefund(tx, id);
        await checkAccess(tx, session, found.saleId);
        return found;
      });
      const req: TenderRefundRequest = {
        submissionId: row.submissionId,
        tenderId: row.tenderId,
        appliedAmount: centsToDecimal(row.appliedAmount),
        tipAmount: centsToDecimal(row.tipAmount),
        reason: row.reason,
        manualConfirmed: row.manual,
        override,
      };
      let release: (() => void) | undefined;
      let correctionId: string | undefined;
      let releaseFiling: (() => void) | undefined;
      try {
        const authorized = await withTenderRefundAuthorization(
          deps.db,
          deps.clock,
          cfg,
          row.saleId,
          req,
          {
            personId: session.personId,
            sessionId: session.sessionId,
            attempts: overridePinAttempts(pinThrottle, session.deviceId),
          },
          async (tx, authorize) => {
            const current = await readRefund(tx, id);
            await authorize();
            if (current.state === "pending")
              await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
            if (
              current.state === "pending" &&
              current.method === "card" &&
              !current.manual &&
              !tenderRefundIsLive(deps.db, id)
            ) {
              correctionId = await correctionOfLeg(tx, id);
              if (correctionId !== undefined)
                releaseFiling = holdCorrectionFiling(deps.db, correctionId);
              release = claimTenderRefund(deps.db, id);
            }
            return { ...toTenderRefundView(current), ...failedRefundReturned(tx, current) };
          },
        );
        if (release === undefined) return c.json(authorized);
        const held = release;
        release = undefined;
        const settled = await resolveClaimedTenderRefund(commandDeps, id, "retry", held);
        if (settled.state !== "completed" || correctionId === undefined) return c.json(settled);
        const filing = correctionId;
        const filed = await fileCorrectionAutomatically(commandDeps, filing, cfg.origin).catch(
          (error: unknown) => {
            log("error", "invoice_correction.automatic_filing_failed", {
              correctionId: filing,
              refundId: id,
              errorCode: codeOf(error),
            });
            return false;
          },
        );
        const answer: TenderRefundAnswer = filed ? { ...settled, filedCorrection: true } : settled;
        return c.json(answer);
      } catch (error) {
        release?.();
        throw error;
      } finally {
        releaseFiling?.();
      }
    }),
  );
}
