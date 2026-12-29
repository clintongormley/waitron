import { eq } from "drizzle-orm";
import { recordActivity, refunds, tipUsedPrint, type Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  type Decimal,
} from "@waitron/shared";
import {
  checkBillActor,
  requireDashboardPermission,
  requireSettledBill,
  type ActingConfig,
  type ActingPerson,
} from "./acting-person.js";
import { ZERO, invalid } from "./bill-allocation.js";
import { readBillBalance, usableTips, type BillBalance } from "./bill-balance.js";
import { readPaymentRows, storeBillPayment } from "./bill-payment-rows.js";
import { checkTradingFor, findSubmission, requirePayableBill } from "./bill-payments.js";
import { readTillBalance } from "./guest-split.js";
import { remainingKeptTip } from "./kept-tip-shares.js";
import { refundParentOf, type RefundParent } from "./refund-parent.js";
import { insertRefundReservation, reserveTenderRefund } from "./tender-refund-reservation.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

/** Pays `ask.amount` of what the bill owes with the tip still held on it: a refund of the tip and a
 * payment of the same amount, stored under one {@link tipUsedPrint}. No money moves, so no drawer
 * opens, and the bill is left for staff to close. `ask.outstanding` is what the person saw it owe. */
export async function payWithTip(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: ActingConfig,
  workingOrderId: string,
  submissionId: string,
  ask: { amount: Decimal; outstanding: Decimal },
  operator: ActingPerson,
): Promise<BillBalance> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const dashboard = await checkBillActor(tx, cfg, operator);
  if (dashboard) requireDashboardPermission(dashboard, "payment.take");
  const amount = decimalToCents(ask.amount);
  if (amount <= 0) throw invalid("amount");
  const print = tipUsedPrint(submissionId, amount);
  const reading = deps.clock.now();
  const now = reading.instant;
  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  if (earlier.payment?.fingerprint === print) return readTillBalance(tx, workingOrderId, { now });
  if (earlier.payment !== undefined || earlier.refund !== undefined)
    throw new AppError("submission.id_reused", { submissionId });
  if (dashboard) await requireSettledBill(tx, workingOrderId);

  const bill = await readBillBalance(tx, workingOrderId, { now });
  const changed = () => new AppError("bill.changed", { workingOrderId });
  if (compareDecimal(bill.outstanding, ask.outstanding) !== 0) throw changed();
  await requirePayableBill(tx, workingOrderId);
  await refuseRefundInProgress(tx, [workingOrderId]);
  await refusePendingPartPayment(tx, [workingOrderId], "any");
  if (amount > decimalToCents(bill.tipToUse ?? ZERO)) throw changed();
  await checkTradingFor(tx, deps, cfg, reading);

  const at = now.toISOString();
  const by = { requestedBy: operator.personId, authorizedBy: operator.personId };
  const reason = "Tip used to pay the bill";
  const { returned } = await readPaymentRows(tx, [workingOrderId], true);
  const taken: { billPaymentId: string; amount: Decimal }[] = [];
  let left = amount;
  let refundId = submissionId;
  for (const { id: billPaymentId, method, refundable } of usableTips(bill.payments, returned)) {
    if (left === 0) break;
    const cents = Math.min(left, decimalToCents(refundable.tip));
    for (const { parent, share } of await tipParts(tx, billPaymentId, cents)) {
      const refund =
        parent.kind === "payment"
          ? await insertRefundReservation(tx, cfg, {
              billPaymentId,
              method: "cash",
              submissionId: refundId,
              fingerprint: print,
              appliedAmount: 0,
              tipAmount: share,
              reason,
              ...by,
              createdAt: at,
            })
          : (
              await reserveTenderRefund(
                tx,
                cfg,
                parent.saleId,
                {
                  submissionId: refundId,
                  tenderId: parent.tenderId,
                  appliedAmount: ZERO,
                  tipAmount: centsToDecimal(share),
                  reason,
                  ...(method === "card" && { cashInstead: true as const }),
                },
                by,
                at,
                { backend: deps.backend, reading },
                undefined,
                { storedPrint: print },
              )
            ).refund;
      await tx
        .update(refunds)
        .set({ state: "completed", completedAt: at })
        .where(eq(refunds.id, refund.id));
      refundId = crypto.randomUUID();
    }
    taken.push({ billPaymentId, amount: centsToDecimal(cents) });
    left -= cents;
  }
  await storeBillPayment(
    tx,
    {
      submissionId,
      expectedEdit: null,
      kind: "contribution",
      method: "cash",
      tendered: ask.amount,
    },
    { applied: ask.amount, tip: ZERO },
    {
      workingOrderId,
      fingerprint: print,
      requestedBy: operator.personId,
      ...cfg.origin,
      state: "received",
      createdAt: at,
      receivedAt: at,
    },
  );
  await recordActivity(tx, {
    kind: "bill.tip_used",
    subjectId: workingOrderId,
    personId: operator.personId,
    deviceId: cfg.origin.deviceId,
    data: { amount: centsToDecimal(amount), payments: taken },
  });
  return readTillBalance(tx, workingOrderId, { now });
}

/** `cents` of the payment's tip, by what each part is refunded from. What Keep as tip added after a
 * day close is on the payment alone; the rest is on the receipt, once the bill has one. */
async function tipParts(
  tx: Transaction,
  paymentId: string,
  cents: number,
): Promise<{ parent: RefundParent; share: number }[]> {
  const own = await refundParentOf(tx, paymentId);
  const kept = Math.min(cents, await remainingKeptTip(tx, paymentId));
  const ofKept = kept > 0 ? await refundParentOf(tx, paymentId, true) : own;
  if (ofKept.kind === own.kind) return [{ parent: own, share: cents }];
  const parts = [
    { parent: ofKept, share: kept },
    { parent: own, share: cents - kept },
  ];
  return parts.filter(({ share }) => share > 0);
}
