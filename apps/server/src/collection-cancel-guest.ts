import { randomUUID } from "node:crypto";
import type { KeyRing } from "@waitron/credentials";
import { authenticateOrderKey } from "./collection-key.js";
import { collectionContact, collectionOrderView } from "./collection-view.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { carryNewTenderRefund, refuseUntilRefundable } from "./tender-refund-completion.js";
import { claimTenderRefund, resolveClaimedTenderRefund } from "./tender-refund-sends.js";
import { refuseUnlessProviderRefunds, type TenderRefundDeps } from "./tender-refunds.js";
import { eq } from "drizzle-orm";
import { withTransaction, collectionSchedule, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, saleId } from "@waitron/shared";
import { collectionDepartments, readCollectionTimes } from "@waitron/venue-service";
import { collectionClosed } from "./collection-send.js";
import { changeBasket, guestCancellationCandidate } from "./collection-cancel.js";
import { insertCorrection, previewInvoiceCorrection } from "./invoice-corrections.js";
import { runServiceCommand, fingerprint } from "./parties.js";
import { reserveTenderRefund, type RefundFiscal } from "./tender-refund-reservation.js";
import type { TradingContext } from "./trading-context.js";

export async function reserveGuestCancellation(
  tx: Transaction,
  cfg: TradingContext,
  fiscal: RefundFiscal,
  orderId: string,
  submissionId: string,
  change = false,
) {
  const { backend, reading } = fiscal;
  const candidate = await guestCancellationCandidate(tx, orderId, reading.instant);
  if (!candidate) return null;
  if (change) {
    if (!(await changeBasket(tx, orderId, candidate))) return null;
    if ((await collectionDepartments(tx)).length > 1)
      throw new CancellationRefusal(409, "ordering.not_open");
    const closed = collectionClosed(
      await readCollectionTimes(tx, reading.instant, {
        live: false,
        departmentId: candidate.departmentId,
      }),
    );
    if (closed) throw new CancellationRefusal(409, "ordering.not_open", closed);
  }
  const createdAt = reading.instant.toISOString();
  await tx
    .update(collectionSchedule)
    .set({ cancelledAt: createdAt })
    .where(eq(collectionSchedule.orderId, orderId));
  if (candidate.left === 0) return { refund: null };
  const original = saleId(candidate.saleId);
  const gross = centsToDecimal(candidate.left);
  const preview = await previewInvoiceCorrection(tx, backend, cfg, reading, original, { gross });
  const customer = { ...cfg, origin: { source: "customer", deviceId: null } as const };
  const reason = "Customer cancelled collection";
  const { id } = await insertCorrection(
    tx,
    { cfg: customer },
    original,
    { submissionId },
    preview,
    fingerprint({ orderId, submissionId }),
    reason,
    createdAt,
  );
  const { refund } = await reserveTenderRefund(
    tx,
    customer,
    original,
    {
      // The old box's refund can arrive with the page's id after a switch.
      submissionId: randomUUID(),
      tenderId: candidate.tenderId,
      appliedAmount: gross,
      tipAmount: "0.00",
      reason,
      invoiceCorrection: { id, requestId: submissionId },
    },
    { requestedBy: null, authorizedBy: null },
    createdAt,
    { ...fiscal, collectionCancellation: true },
  );
  return { refund };
}

class CancellationRefusal extends Error {
  constructor(
    readonly status: 409 | 410,
    readonly code: string,
    readonly params: Record<string, string | null> = {},
  ) {
    super(code);
  }
}

export async function cancelGuestCollection(
  deps: TenderRefundDeps,
  ring: KeyRing,
  key: string,
  submissionId: string,
  language?: string,
  change = false,
) {
  const { db, cfg, backend } = deps;
  let claimed: { id: string; release: () => void } | undefined;
  try {
    const reply = await withTransaction(db, async (tx) => {
      const reading = deps.clock.now();
      const now = reading.instant;
      const auth = await authenticateOrderKey(tx, ring, key, now.getTime());
      if ("error" in auth) return { status: auth.status, error: { code: auth.error, params: {} } };
      const id = auth.workingOrderId;
      return runServiceCommand(
        tx,
        { kind: "guest" },
        submissionId,
        change ? "guest.change" : "guest.cancel",
        { key },
        async () => {
          if (auth.expired) throw new CancellationRefusal(410, "order.closed");
          if (auth.copied) throw new CancellationRefusal(409, "copied_bill.unanswered");
          await requireEconomicWrite(tx, cfg, deps.admission);
          await refuseUntilRefundable(tx, backend, cfg.nodeId, reading);
          const reserved = await reserveGuestCancellation(
            tx,
            cfg,
            { backend, reading },
            id,
            submissionId,
            change,
          );
          const order = await collectionOrderView(tx, id, {
            now,
            payment: null,
            language,
          });
          if (!reserved)
            throw new CancellationRefusal(409, "order.cannot_cancel", { state: order.state });
          const { refund } = reserved;
          if (!refund) return { order };
          await carryNewTenderRefund(tx, deps, cfg.nodeId, reading, refund, {
            beforeCompletion: async (row) => {
              try {
                await refuseUnlessProviderRefunds(tx, deps, row);
              } catch (error) {
                if (error instanceof AppError && error.code === "tender.refund_unavailable")
                  throw new CancellationRefusal(
                    409,
                    "order.refund_unavailable",
                    await collectionContact(tx, id),
                  );
                throw error;
              }
            },
          });
          claimed = { id: refund.id, release: claimTenderRefund(db, refund.id) };
          return { order };
        },
      );
    });
    if (claimed) {
      const { id, release } = claimed;
      claimed = undefined;
      // The resolver owns the claim through settlement, including after the guest reply.
      void resolveClaimedTenderRefund(deps, id, "retry", release).catch((error: unknown) => {
        deps.log?.("error", "tender_refund.recovery_failed", {
          refundId: id,
          errorCode: error instanceof AppError ? error.code : "unknown",
        });
      });
    }
    return reply;
  } catch (error) {
    if (error instanceof CancellationRefusal)
      return { status: error.status, error: { code: error.code, params: error.params } };
    if (error instanceof AppError && error.code === "submission.id_reused")
      return { status: 409 as const, error: { code: error.code, params: {} } };
    throw error;
  } finally {
    claimed?.release();
  }
}
