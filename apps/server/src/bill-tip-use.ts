import { datedLate } from "./close-of-day.js";
import { withIssuanceTransaction } from "@waitron/core";
import { assertPaymentAllergyAnswered } from "./bill-payment-allergy.js";
import { issueWhenFullyPaid } from "./bill-payment-settlement.js";
import type {
  BillPaymentRequest,
  BillPaymentDeps,
  BillPaymentResult,
} from "./bill-payment-types.js";
import { pinnedAt } from "./issue-moment.js";
import { refuseChangedInvoice } from "./merge-invoice.js";
import { printerLookup } from "./receipt-print.js";
import { reportManualClose } from "./reopened-bill-settle.js";
import { storeSentReceiptLanguage } from "./till-sale.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { eq } from "drizzle-orm";
import { isTipUsed, recordActivity, refunds, tipUsedPrint, type Transaction } from "@waitron/db";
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
import {
  readBillBalance,
  tipUseRefusal,
  usableTip,
  usableTips,
  type BillBalance,
} from "./bill-balance.js";
import { readPaymentRows, storeBillPayment } from "./bill-payment-rows.js";
import {
  captureBillPaymentAttendance,
  checkBillPayable,
  checkCoveringPayment,
  checkIssuable,
  diskFullBeforePayment,
  resultOf,
  checkTradingFor,
  findSubmission,
  requirePayableBill,
} from "./bill-payments.js";
import { readTillBalance } from "./guest-split.js";
import { remainingKeptTip } from "./kept-tip-shares.js";
import { refundParentOf, type RefundParent } from "./refund-parent.js";
import { insertRefundReservation, reserveTenderRefund } from "./tender-refund-reservation.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

type TipAsk = { amount: Decimal; outstanding: Decimal };
type TipPayment = TipAsk &
  Pick<
    BillPaymentRequest,
    "submissionId" | "expectedEdit" | "shownInvoice" | "receiptLanguage" | "noReceiptRequest"
  >;

export async function takeTipPayment(
  deps: BillPaymentDeps,
  cfg: DeviceRequestConfig,
  id: string,
  req: TipPayment,
  operator: ActingPerson,
): Promise<BillPaymentResult> {
  const pending = diskFullBeforePayment(deps);
  const preRead = pending !== false && (await pending);
  const manualClose: { refused?: AppError } = {};
  return withIssuanceTransaction(
    deps.db,
    async (tx) => {
      const used = await applyTip(tx, deps, cfg, id, req.submissionId, req, operator, {
        req,
        diskFull: () => preRead || (deps.disk?.noted() ?? false),
      });
      const { payment, reading } = used;
      if (!reading) return resultOf(tx, deps, cfg, payment, null, null);
      await captureBillPaymentAttendance(tx, payment, deps.attendance, {
        at: reading.instant.toISOString(),
      });
      if (!used.last) return resultOf(tx, deps, cfg, payment, null, reading.instant);
      const paidAt = { ...deps, clock: pinnedAt(deps.clock, reading) };
      const { invoice } = await issueWhenFullyPaid(tx, paidAt, cfg, id, operator.personId, {
        waitForReceipt: !req.noReceiptRequest,
        printers: printerLookup(tx, cfg.origin),
        ...(used.payable!.reopened
          ? { closeZero: "pressed", manualClose }
          : {
              received: payment.receivedAt!,
              ...(await datedLate(tx, id, used.payable!.partyId, reading.instant)),
            }),
      });
      const result = await resultOf(tx, deps, cfg, payment, invoice, reading.instant);
      // A reopened bill can return no invoice on either success or refusal.
      if (result.balance.status !== "settled")
        throw new Error("Tip payment did not close the bill");
      return result;
    },
    deps.log,
  ).catch(async (error: unknown) => {
    if (manualClose.refused && error === manualClose.refused)
      await reportManualClose(deps, id, manualClose.refused);
    throw error;
  });
}

export async function payWithTip(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: ActingConfig,
  workingOrderId: string,
  submissionId: string,
  ask: TipAsk,
  operator: ActingPerson,
): Promise<BillBalance> {
  const { reading } = await applyTip(tx, deps, cfg, workingOrderId, submissionId, ask, operator);
  const balance = await readTillBalance(tx, workingOrderId, {
    now: reading?.instant ?? deps.clock.now().instant,
  });
  if (cfg.origin.source === "dashboard") delete balance.tipAvailable;
  return balance;
}

async function applyTip(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: ActingConfig,
  workingOrderId: string,
  submissionId: string,
  ask: TipAsk,
  operator: ActingPerson,
  till?: { req: TipPayment; diskFull: () => boolean },
) {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const dashboard = await checkBillActor(tx, cfg, operator);
  if (dashboard) requireDashboardPermission(dashboard, "payment.take");
  const amount = decimalToCents(ask.amount);
  if (amount <= 0) throw invalid("amount");
  if (dashboard) await requireSettledBill(tx, workingOrderId);

  const earlier = await findSubmission(tx, workingOrderId, submissionId);
  const { payment } = earlier;
  if (payment && isTipUsed(payment) && payment.tendered === amount)
    return { payment, reading: null };
  if (payment !== undefined || earlier.refund !== undefined)
    throw new AppError("submission.id_reused", { submissionId });

  const reading = deps.clock.now();
  const now = reading.instant;
  const bill = await readBillBalance(tx, workingOrderId, { now });
  const changed = () => new AppError("bill.changed", { workingOrderId });
  if (compareDecimal(bill.outstanding, ask.outstanding) !== 0) throw changed();
  const checked = till ? await checkBillPayable(tx, workingOrderId, operator, till.req) : undefined;
  if (!checked) await requirePayableBill(tx, workingOrderId);
  const { returned } = await readPaymentRows(tx, [workingOrderId], true);
  const tips = usableTips(bill.payments, returned);
  const refusal = await tipUseRefusal(tx, bill, tips);
  if (refusal !== null) throw refusal;
  if (amount > decimalToCents(bill.tipToUse ?? ZERO)) throw changed();
  await checkTradingFor(tx, deps, cfg, reading);

  const last = compareDecimal(ask.amount, ask.outstanding) === 0;
  if (till && checked) {
    const { req, diskFull } = till;
    await refuseChangedInvoice(tx, workingOrderId, req.shownInvoice);

    const { payable, figures } = checked;
    await assertPaymentAllergyAnswered(tx, workingOrderId, payable.partyId);
    await checkIssuable(
      tx,
      deps,
      cfg,
      workingOrderId,
      { payable, total: figures.meal, reading },
      { diskFull, log: deps.log },
    );
    if (last) {
      await checkCoveringPayment(tx, deps, cfg, workingOrderId, checked);
      if (!payable.invoiced)
        await storeSentReceiptLanguage(tx, workingOrderId, payable, req.receiptLanguage);
    }
  }
  const at = now.toISOString();
  const by = { requestedBy: operator.personId, authorizedBy: operator.personId };
  const reason = "Tip used to pay the bill";
  const print = tipUsedPrint();
  const taken: { billPaymentId: string; amount: Decimal }[] = [];
  let left = amount;
  for (const tip of tips) {
    if (left === 0) break;
    const { id: billPaymentId, method } = tip;
    const cents = Math.min(left, decimalToCents(usableTip(tip)));
    for (const { parent, share } of await tipParts(tx, billPaymentId, cents)) {
      const refund =
        parent.kind === "payment"
          ? await insertRefundReservation(tx, cfg, {
              billPaymentId,
              method: "cash",
              submissionId: crypto.randomUUID(),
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
                  submissionId: crypto.randomUUID(),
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
                { tipUsedPrint: print },
              )
            ).refund;
      await tx
        .update(refunds)
        .set({ state: "completed", completedAt: at })
        .where(eq(refunds.id, refund.id));
    }
    taken.push({ billPaymentId, amount: centsToDecimal(cents) });
    left -= cents;
  }
  const stored = await storeBillPayment(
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
  return { payment: stored, reading, last, payable: checked?.payable };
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
