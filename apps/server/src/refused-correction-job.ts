import "./errors.js";
import { recordIncident } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import { prepareIssueClock, type FiscalBackend } from "@waitron/fiscal";
import type { ModuleRouteContext } from "@waitron/module";
import { codeOf } from "@waitron/server-kit";
import { AppError, jobOrigin, saleId as brandSaleId } from "@waitron/shared";
import { clockUnconfirmedRefusal } from "./bill-payment-failures.js";
import type { ClockWatch } from "./clock-watch.js";
import type { JobDefinition } from "./job-runner.js";
import type { Logger } from "./logger.js";
import { readInvoiceNumber } from "./stored-order-lines.js";

const CHECK_MS = 60_000;

/** Issues again, by itself, each correction the tax agency refused for a future date, once the
 * clock watch has settled that refusal. Filing, sending and the alert are one transaction, so an
 * error that escapes leaves the correction due at the next pass; a document that could not be
 * queued is listed as undelivered instead. The pass tries every due one, then throws the first
 * failure; a time no longer confirmed is not one. */
export function refusedCorrectionJob(
  ctx: Pick<ModuleRouteContext, "db" | "recordGeneration" | "replacementDelivery">,
  backend: Pick<FiscalBackend, "refusedCorrectionsDue" | "reissueRefusedCorrection">,
  clockWatch: Pick<ClockWatch, "refusalsSettledTo">,
  applies: () => boolean,
  log: Logger,
): JobDefinition {
  const { nodeId, clock, requireWritable } = ctx.recordGeneration!;

  const issueAgain = (recordId: string, signal: AbortSignal) =>
    withTransaction(ctx.db, async (tx) => {
      // Asked under the write lock: a stepdown, or a jump of the clock, may have come meanwhile.
      if (signal.aborted || !applies()) return;
      // Read before the check, so the time that is checked is the one that dates the filing.
      const checked = await prepareIssueClock(tx, { nodeId }, clock);
      const upToPosition = clockWatch.refusalsSettledTo();
      const issued = await backend.reissueRefusedCorrection!(tx, {
        nodeId,
        recordId,
        upToPosition,
        clock: checked,
        requireWritable,
      });
      if (issued === null) return;
      await ctx.replacementDelivery!.sendReplacement(tx, issued);
      const saleId = brandSaleId(issued.saleId);
      await recordIncident(tx, {
        origin: jobOrigin("fiscal_filing"),
        saleId,
        error: new AppError("fiscal.correction_issued_again", {
          number: await readInvoiceNumber(tx, brandSaleId(issued.replacedSaleId)),
          newNumber: await readInvoiceNumber(tx, saleId),
        }),
        severity: "warning",
        detectedAt: checked.now().instant,
      });
    });

  return {
    name: "fiscal.refused_corrections",
    applies,
    minSleepMs: 0,
    maxSleepMs: CHECK_MS,
    backoff: { firstMs: CHECK_MS, maxMs: CHECK_MS },
    async pass({ signal }) {
      const failures: unknown[] = [];
      const upTo = clockWatch.refusalsSettledTo();
      for (const recordId of (await backend.refusedCorrectionsDue?.(ctx.db, nodeId, upTo)) ?? [])
        await issueAgain(recordId, signal).catch((error: unknown) => {
          if (clockUnconfirmedRefusal(error)) return;
          failures.push(error);
          const fields = { recordId, errorCode: codeOf(error) };
          log("warn", "fiscal.refused_correction_not_issued", fields);
        });
      if (failures.length > 0) throw failures[0];
      return { nextDueAt: null };
    },
  };
}
