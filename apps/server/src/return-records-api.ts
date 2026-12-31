import { warnMissingMoney } from "./return-money-alert.js";
import { stopReturnedCollection } from "./collection-cancel.js";
import { savePaymentDifference } from "./return-payment-differences.js";
import { peerBodyLimit } from "./peer-route-limits.js";
import { and, desc, eq } from "drizzle-orm";
import { readOpenHandoverOperation } from "@waitron/node-db";
import { BEFORE_ACTIVATION } from "@waitron/handover";
import { recordReturnBatchTx, returnCompletedFor } from "./return-completion.js";
import { advanceHandoverTx } from "./handover-store.js";
import { AppError, jobOrigin } from "@waitron/shared";
import type { Context, Hono } from "hono";
import {
  handoverActivations,
  readNodeMembership,
  withNodeTransaction,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { canonicalize, type CanonicalValue } from "@waitron/membership";
import { codeOf, createErrorBoundary, readJsonBody, type Logger } from "@waitron/server-kit";
import {
  billsSoldOnOldBox,
  billsTakingOffTooMuch,
  closeBillsSoldOnOldBox,
  correctReceiptsTakingOffTooMuch,
} from "./copied-bill-return.js";
import { signAsThisBox } from "./handover-signing.js";
import { returnDigest, type ReturnRecordsDeps } from "./return-records.js";
import { checkedSeat, refuseReturn } from "./return-records-check.js";
import { watchReturn, type ReturnStops } from "./return-stop-alert.js";
import type { TradingContext } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

export function mountReturnRecordsApi(
  app: Hono,
  deps: ReturnRecordsDeps & {
    requireWritable(): void;
    wake(): void;
    tradingContext: TradingContext;
    trading: Omit<TillSaleDeps, "db" | "log">;
    returnStops: ReturnStops;
  },
  log: Logger,
): void {
  const run = createErrorBoundary(
    {
      "handover.return_refused": 409,
      "membership.held_untrusted": 409,
      "node.read_only": 409,
      "fiscal.return_clock_ahead": 409,
      "fiscal.return_record_clash": 409,
      "attendance.return_entry_clash": 409,
      "attendance.return_entry_invalid": 409,
    },
    "return-records.failed",
  );
  const watched = (c: Context, receive: Parameters<typeof watchReturn>[2]) =>
    run(c, log, async () => watchReturn(deps, await readJsonBody<unknown>(c), receive));
  app.use("/api/node/return-records", peerBodyLimit(524288));
  app.post("/api/node/return-records", (c) =>
    watched(c, async ({ body, chart, source }, paymentWaiting) => {
      const seat = checkedSeat(deps, body);
      const skippedLines = (saleId: string, reason: string) =>
        log("warn", "return-records.skipped_lines", { saleId, reason });
      const outcome = await withNodeTransaction(deps.node, async (node) => {
        const operation = await readOpenHandoverOperation(node, deps.nodeId);
        const awaitingReturn =
          operation?.state === "activated" || operation?.state === "return_pending";
        const result = await withTransaction(deps.db, async (tx) => {
          deps.requireWritable();
          const held = await readNodeMembership(tx);
          if (
            canonicalize(held as unknown as CanonicalValue) !==
            canonicalize(chart as unknown as CanonicalValue)
          )
            return refuseReturn("membership changed");
          if (body.part === "others") {
            const now = deps.now?.() ?? new Date();
            const complete = await seat.receive(tx, source, body.payload!, now, {
              skippedLines,
              others: { destinationNodeId: deps.nodeId },
            });
            return typeof complete === "boolean" ? { others: complete } : complete;
          }
          const open =
            operation?.role === "destination" && operation.sourceNodeId === source
              ? operation
              : undefined;
          // With no open takeover from this box, a late return still proves it came back, so it is
          // recorded against this box's latest activation from it; no node.db state moves.
          const activation = open
            ? await matchingActivation(tx, open.operationId, source, deps.nodeId)
            : await latestActivation(tx, source, deps.nodeId);
          const takeover = activation?.operationId;
          const now = deps.now?.() ?? new Date();
          const complete = await seat.receive(tx, source, body.payload!, now, {
            skippedLines,
            paymentWaiting,
            own:
              activation?.scenario === "emergency"
                ? {
                    stopCollection: (row) => stopReturnedCollection(tx, deps.tradingContext, row),
                    recordDifference: (row) =>
                      savePaymentDifference(tx, activation.operationId, row, now),
                  }
                : {},
          });
          // A return after two switches can arrive without a direct takeover from this box.
          if (activation?.scenario !== "controlled")
            await warnMissingMoney(tx, body.money, now, log);
          if (typeof complete !== "boolean") return complete;
          if (takeover !== undefined && complete)
            await recordReturnBatchTx(tx, {
              operationId: takeover,
              inventory: body.inventory as string,
              index: body.index as number,
              count: body.count as number,
              digest: returnDigest({ module: body.module!, payload: body.payload! }),
            });
          return {
            complete,
            takeover,
            open: open !== undefined,
            // Only read while the takeover waits for its return, the one time the answer is used;
            // otherwise the check would read every recorded batch for nothing.
            returned:
              open !== undefined &&
              awaitingReturn &&
              takeover !== undefined &&
              (await returnCompletedFor(tx, takeover)),
          };
        });
        if ("refusal" in result) return result;
        if (result.others !== undefined) return result.others;
        const state = operation?.state;
        // Venue saved the activation but node.db has not yet: no receipt, so the old box resends
        // once this operation is activated and the replay takes the steps below.
        if (result.open && BEFORE_ACTIVATION.some((step) => step === state))
          return "before activation";
        // A failure here sends no receipt, so the old box resends and the replay takes these steps.
        if (result.open && result.takeover !== undefined && awaitingReturn) {
          await advanceHandoverTx(node, deps.nodeId, result.takeover, "return_pending", {});
          if (result.returned)
            await advanceHandoverTx(node, deps.nodeId, result.takeover, "return_complete", {});
        }
        return result.complete;
      });
      // Its own transaction, after the batch has committed: a failed close must not roll back the
      // returned invoices, or the old box would resend them forever. Every asking bill is read, not
      // only this batch's, so a close that failed once is retried by the next batch.
      // The old box's own correction of a receipt can come in a later batch than the give-back that
      // led to it, so none is corrected here before the last one. An earlier box's batches have a last
      // one too, so whether the old box's records are all here is asked as well.
      await closeSoldBills(deps, log, body.index === (body.count as number) - 1);
      deps.wake();
      // A refusal must not undo facts the venue transaction has already accounted for.
      if (outcome === "before activation") refuseReturn("activating");
      if (typeof outcome !== "boolean") throw new AppError(outcome.refusal, outcome.params ?? {});
      const digest = returnDigest({ module: body.module!, payload: body.payload! });
      c.header("Cache-Control", "no-store");
      const reply = async () =>
        c.json(
          await signAsThisBox(deps, "return-receipt", {
            venue: body.venue!,
            sourceNodeId: body.sourceNodeId!,
            destinationNodeId: deps.nodeId,
            inventory: body.inventory,
            index: body.index,
            nonce: body.nonce,
            ...(body.part === undefined ? {} : { part: body.part }),
            digest,
            accounted: outcome,
          }),
          200,
        );
      return { accounted: outcome, reply };
    }),
  );
}

async function closeSoldBills(
  deps: Parameters<typeof mountReturnRecordsApi>[1],
  log: Logger,
  last: boolean,
): Promise<void> {
  try {
    const billIds = await billsSoldOnOldBox(deps.db, deps.tradingContext.nodeId, log);
    const corrects = last && billsTakingOffTooMuch(deps.db, undefined, true).length > 0;
    if (billIds.length === 0 && !corrects) return;
    const cfg = { ...deps.tradingContext, origin: jobOrigin("handover_return") };
    await withTransaction(deps.db, async (tx) => {
      deps.requireWritable();
      await closeBillsSoldOnOldBox(tx, cfg, billIds, log);
      const { db, trading, tradingContext } = deps;
      if (corrects)
        await correctReceiptsTakingOffTooMuch(tx, { ...trading, db, log }, tradingContext);
    });
  } catch (error) {
    log("error", "copied_bill.return_close_failed", { errorCode: codeOf(error) });
  }
}

async function matchingActivation(
  tx: Transaction,
  operationId: string,
  sourceNodeId: string,
  destinationNodeId: string,
) {
  const [activation] = await tx
    .select({
      operationId: handoverActivations.operationId,
      scenario: handoverActivations.scenario,
    })
    .from(handoverActivations)
    .where(
      and(
        eq(handoverActivations.operationId, operationId),
        eq(handoverActivations.sourceNodeId, sourceNodeId),
        eq(handoverActivations.destinationNodeId, destinationNodeId),
      ),
    );
  return activation;
}

async function latestActivation(tx: Transaction, sourceNodeId: string, destinationNodeId: string) {
  const [activation] = await tx
    .select({
      operationId: handoverActivations.operationId,
      scenario: handoverActivations.scenario,
    })
    .from(handoverActivations)
    .where(
      and(
        eq(handoverActivations.sourceNodeId, sourceNodeId),
        eq(handoverActivations.destinationNodeId, destinationNodeId),
      ),
    )
    .orderBy(desc(handoverActivations.activatedAt), desc(handoverActivations.operationId))
    .limit(1);
  return activation;
}
