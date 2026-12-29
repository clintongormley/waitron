import { paymentSendsDishes } from "./bill-payment-allergy.js";
import type { Decimal } from "@waitron/shared";
import type { DishSelection } from "./guest-payment-items.js";
import type { TableDeps } from "./guest-send.js";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { receiptOriginalJobs } from "./invoice-delivery.js";
import { VENUE_SERVICE } from "./modules.js";
import { wasReopened } from "./receipt-version.js";
import type { TablePress } from "./customer-menu-public.js";
import type { BillPaymentsLoopDeps } from "./bill-payments-loop.js";
import { phonePaymentAvailable } from "./table-payment.js";
import type { KeyRing } from "@waitron/credentials";
import { billPayments, sales, type Transaction } from "@waitron/db";
import { payments } from "@waitron/payments";
import { and, eq } from "drizzle-orm";
import { resolveVisit } from "./guest-visit.js";

export type PaymentVisit = { ring: KeyRing; pass: string; language: string | undefined };

export type OnlinePayment = {
  submissionId: string;
  applied: Decimal;
  tip: Decimal;
  receiptEmail: string | null;
} & (
  | {
      visit?: PaymentVisit;
      workingOrderId: string;
      what?: "amount" | "everything" | "share" | DishSelection;
      /** How many people a share pays for. */
      people?: number;
      approvedOrder?: never;
    }
  | {
      visit: PaymentVisit;
      approvedOrder: { deps: TableDeps; id: string };
      what?: never;
      people?: never;
    }
);

export class GuestPaymentRefusal extends Error {
  constructor(
    readonly status: 400 | 401 | 409 | 410,
    readonly code: string,
    readonly params: Record<string, string | number | string[]> = {},
  ) {
    super(code);
  }
}

export async function payingPhone(tx: Transaction, visit: PaymentVisit, now: Date, billId: string) {
  const resolved = await resolvePayer(tx, visit, now, billId);
  return resolved.phoneId;
}

export async function resolvePayer(
  tx: Transaction,
  visit: PaymentVisit,
  now: Date,
  billId: string,
) {
  const resolved = await resolveVisit(tx, visit.ring, visit.pass, now.getTime(), billId);
  if (resolved.error) {
    if (resolved.status === 400) throw new GuestPaymentRefusal(401, "pass.invalid");
    throw new GuestPaymentRefusal(resolved.status, resolved.error);
  }
  if (resolved.billId !== billId) throw new GuestPaymentRefusal(409, "bill.closed", { billId });
  if (
    resolved.partyId &&
    (await VENUE_SERVICE.readPartyAllergy(tx, resolved.partyId)).answer === null &&
    (await paymentSendsDishes(tx, billId, resolved.partyId))
  )
    throw new GuestPaymentRefusal(409, "payment.not_offered");
  return resolved;
}

export async function refusePendingPhonePayment(tx: Transaction, phoneId: string) {
  const [saved] = await tx
    .select({ paymentId: payments.paymentRef })
    .from(payments)
    .innerJoin(billPayments, eq(payments.billPaymentId, billPayments.id))
    .where(and(eq(billPayments.phoneId, phoneId), eq(billPayments.state, "pending")))
    .limit(1);
  if (saved) throw new GuestPaymentRefusal(409, "payment.in_progress", saved);
}

export async function hasOriginalPrint(tx: Transaction, saleId: string) {
  const jobs = await receiptOriginalJobs(tx, saleId);
  return jobs.some((job) => job.status !== "failed" || job.attempts < MAX_DELIVERY_ATTEMPTS);
}

export async function canPayPrintedBill(tx: Transaction, billId: string) {
  const context = await VENUE_SERVICE.findOrderContext(tx, billId);
  return context?.tablePayFirst === false && !(await wasReopened(tx, billId));
}

export async function printedBillForPayment(tx: Transaction, billId: string) {
  if (!(await canPayPrintedBill(tx, billId))) return false;
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId))
    .limit(1);
  return !!sale && hasOriginalPrint(tx, sale.id);
}

export function paymentTarget(
  deps: BillPaymentsLoopDeps,
  ring: KeyRing,
  pass: string,
  table: TablePress["table"] | undefined,
  workingOrderId: string | undefined,
) {
  if (!table) return { workingOrderId: workingOrderId! };
  const visit = {
    ring,
    pass,
    language: table.receipt.kind === "email" ? table.receipt.language : undefined,
  };
  if (table.orderId !== undefined) {
    const { db, cfg, clock } = deps;
    const order = {
      db,
      cfg,
      ring,
      now: () => clock.now().instant,
      payFirstAvailable: (tx: Transaction, tableId: string) =>
        phonePaymentAvailable(tx, deps, tableId),
    };
    return { visit, approvedOrder: { id: table.orderId, deps: order } };
  }
  return {
    visit,
    workingOrderId: table.billId,
    what: table.what.kind === "dishes" ? table.what : table.what.kind,
    ...(table.what.kind === "share" && { people: table.what.people }),
  };
}
