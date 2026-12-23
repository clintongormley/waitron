import { randomUUID } from "node:crypto";
import { settleFromProviderRow } from "./bill-payments-loop.js";
import { and, eq } from "drizzle-orm";
import { billPayments, withTransaction, workingOrders } from "@waitron/db";
import { SUMUP_PROVIDER } from "@waitron/payments-sumup";
import type { PolledPaymentProvider } from "@waitron/payments";
import { insertInitiated, payments, readPaymentsSettings } from "@waitron/payments";
import { AppError, addDecimal, decimalToCents, isValidEmail } from "@waitron/shared";
import {
  checkTradingFor,
  checkIssuable,
  diskFullBeforePayment,
  checkCoveringPayment,
  findSubmission,
  requireOpenBill,
} from "./bill-payments.js";
import { confirmAllocation, invalid, MONEY } from "./bill-allocation.js";
import { fundsOf, readBillFigures, readHeld, refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { fingerprint } from "./parties.js";
import { withIssuanceTransaction } from "@waitron/core";
import { prepareIssueClock } from "@waitron/fiscal";
import { pinnedAt } from "./issue-moment.js";
import type { BillPaymentDeps } from "./bill-payment-types.js";
import type { TradingContext } from "./trading-context.js";
import type { Decimal } from "@waitron/shared";

type OnlinePayment = {
  workingOrderId: string;
  submissionId: string;
  applied: Decimal;
  tip: Decimal;
  receiptEmail: string;
};

export async function reserveOnlinePayment(
  deps: BillPaymentDeps,
  cfg: TradingContext,
  request: OnlinePayment,
) {
  const prior = await findSubmission(deps.db, request.workingOrderId, request.submissionId);
  const emailAvailable =
    !prior.payment && !prior.refund && (await deps.invoiceEmailAvailable?.(deps.db)) === true;
  const full = await diskFullBeforePayment(deps);
  return withIssuanceTransaction(
    deps.db,
    async (tx) => {
      const { nodeId } = cfg;
      const { workingOrderId, submissionId, applied, tip, receiptEmail } = request;
      const print = fingerprint({ applied, tip, receiptEmail });
      const previous = await findSubmission(tx, workingOrderId, submissionId);
      if (previous.payment || previous.refund) {
        const row = previous.payment;
        if (
          !row ||
          row.source !== "customer" ||
          row.workingOrderId !== workingOrderId ||
          row.fingerprint !== print
        )
          throw new AppError("submission.id_reused", { submissionId });
        const [saved] = await tx
          .select({ paymentRef: payments.paymentRef })
          .from(payments)
          .where(eq(payments.billPaymentId, row.id));
        return { paymentRef: saved!.paymentRef, created: false };
      }
      const reading = deps.clock.now();
      await checkTradingFor(tx, deps, cfg, reading);
      const [order] = await tx
        .select({ source: workingOrders.source })
        .from(workingOrders)
        .where(eq(workingOrders.id, workingOrderId));
      if (order?.source !== "customer")
        throw new AppError("working_order.not_found", { workingOrderId });
      await requireOpenBill(tx, workingOrderId);
      await refuseBillHoldingMoney(tx, [workingOrderId]);
      if (!isValidEmail(receiptEmail)) throw invalid("delivery.recipient");
      if (!emailAvailable) throw new AppError("invoice_delivery.email_unavailable", {});
      if (!MONEY.test(applied)) throw invalid("applied");
      if (!MONEY.test(tip)) throw invalid("tip");
      const { held, advances } = await readHeld(tx, [workingOrderId]);
      const figures = await readBillFigures(tx, workingOrderId, advances);
      await checkIssuable(
        tx,
        deps,
        cfg,
        workingOrderId,
        { payable: {}, total: figures.meal, reading },
        {
          diskFull: () => full || (deps.disk?.noted() ?? false),
          ...(deps.log && { log: deps.log }),
        },
      );
      confirmAllocation(
        fundsOf(workingOrderId, figures.meal, held),
        { kind: "contribution", amount: figures.meal, payment: { method: "card", addedTip: tip } },
        (await readPaymentsSettings(tx)).doc,
        { applied, tip },
      );
      await checkCoveringPayment(tx, workingOrderId, advances, figures);
      await prepareIssueClock(tx, cfg, pinnedAt(deps.clock, reading));
      const origin = { source: "customer", deviceId: null } as const;
      const [hold] = await tx
        .insert(billPayments)
        .values({
          ...origin,
          workingOrderId,
          submissionId,
          fingerprint: print,
          kind: "contribution",
          method: "card",
          applied: decimalToCents(applied),
          tip: decimalToCents(tip),
          receiptEmail,
          state: "pending",
        })
        .returning({ id: billPayments.id });
      const paymentRef = randomUUID();
      await insertInitiated(tx, {
        origin,
        workingOrderId,
        nodeId,
        provider: SUMUP_PROVIDER,
        paymentRef,
        amount: addDecimal(applied, tip),
        billPaymentId: hold!.id,
      });
      return { paymentRef, created: true };
    },
    deps.log,
  );
}

export async function startOnlinePayment(
  deps: BillPaymentDeps,
  cfg: TradingContext,
  request: OnlinePayment,
  provider: PolledPaymentProvider,
  currency: string,
  redirectUrl: string,
) {
  const deadline = performance.now() + 500;
  const { paymentRef, created } = await reserveOnlinePayment(deps, cfg, request);
  const waiting = { state: "waiting" } as const;

  async function checkout() {
    const key = and(eq(payments.provider, SUMUP_PROVIDER), eq(payments.paymentRef, paymentRef));
    const [saved] = await deps.db.select().from(payments).where(key);
    if (saved!.state === "captured") return { state: "paid" } as const;
    if (saved!.state !== "initiated") return waiting;
    const input = { paymentRef, amount: addDecimal(request.applied, request.tip), currency };
    const result = await (
      created
        ? provider.initiate({ ...input, redirectUrl })
        : provider.lookup({ ...input, ...(saved!.checkoutId && { checkoutId: saved!.checkoutId }) })
    ).catch(() => null);
    if (!result) return waiting;

    // A verified charge must survive a refusal to issue the receipt. A late
    // checkout link must never overwrite a capture or revive a released hold.
    const now = deps.clock.now().instant;
    const [changed] = await withTransaction(deps.db, (tx) =>
      tx
        .update(payments)
        .set({
          checkoutId: result.checkoutId,
          updatedAt: now.toISOString(),
          ...(result.state === "paid" && {
            state: "captured" as const,
            externalRef: result.externalRef,
            settledAt: now.toISOString(),
          }),
        })
        .where(and(key, eq(payments.state, "initiated")))
        .returning({ id: payments.billPaymentId }),
    );
    if (!changed) return waiting;
    if (result.state === "paid") {
      await withIssuanceTransaction(
        deps.db,
        (tx) => settleFromProviderRow(tx, { ...deps, cfg }, changed.id!, now),
        deps.log,
      );
      return { state: "paid" } as const;
    }
    if (result.state === "pending" && result.url)
      return { state: "pending", url: result.url, declined: result.declined } as const;
    return waiting;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof waiting>((resolve) => {
    timer = setTimeout(() => resolve(waiting), Math.max(0, deadline - performance.now()));
  });
  try {
    return await Promise.race([checkout(), limit]);
  } finally {
    clearTimeout(timer);
  }
}
