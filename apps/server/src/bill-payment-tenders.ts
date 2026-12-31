import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { billAdvances, billPayments, tenders, type Transaction } from "@waitron/db";
import { type findPaymentByBillPayment, findPaymentsByBillPayments } from "@waitron/payments";

/** Joins `billPayments`, left-joined to its `billAdvances`, to its stored tender. A booking's
 * payment is settled before any bill exists, so its tender names no bill payment, or the card charge
 * that took it: only `bill_advances` joins it to its payment on the bill. */
export const tenderOfPayment = or(
  eq(tenders.billPaymentId, billPayments.id),
  eq(tenders.saleId, billAdvances.advanceSaleId),
);

/** The id of the bill payment of the tender `t`; for a booking's, the one on the meal's bill before
 * the card charge that took it. */
export const paymentOfTender = (t: SQL) => sql`coalesce((select bill_payment_id from bill_advances
  where advance_sale_id=${t}.sale_id), ${t}.bill_payment_id)`;

/** The id of the bill payment the refund `r` gave back. */
export const paymentOfRefund = (r: SQL) => sql`coalesce(${r}.bill_payment_id,
  (select ${paymentOfTender(sql`tenders`)} from tenders where id=${r}.tender_id))`;

/** The stored tender of each of these bill payments that has one. */
export async function tendersOfPayments(
  tx: Transaction,
  paymentIds: readonly string[],
): Promise<{ paymentId: string; saleId: string; tenderId: string }[]> {
  if (paymentIds.length === 0) return [];
  return tx
    .select({ paymentId: billPayments.id, saleId: tenders.saleId, tenderId: tenders.id })
    .from(billPayments)
    .leftJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(tenders, tenderOfPayment)
    .where(inArray(billPayments.id, [...paymentIds]));
}

export type CardCharge = NonNullable<Awaited<ReturnType<typeof findPaymentByBillPayment>>>;

/** The card charge each of these payments was taken by, by payment id: a booking's is the one the
 * tender of its own sale names. */
export async function cardsOfPayments(
  tx: Transaction,
  payments: readonly Pick<typeof billPayments.$inferSelect, "id" | "method">[],
): Promise<Map<string, CardCharge>> {
  const charges = new Map(
    payments.flatMap(({ id, method }) => (method === "card" ? [[id, id]] : [])),
  );
  const booked = payments.flatMap(({ id, method }) => (method === "booking_advance" ? [id] : []));
  if (booked.length > 0)
    for (const { id, chargeId } of await tx
      .select({ id: billAdvances.billPaymentId, chargeId: tenders.billPaymentId })
      .from(billAdvances)
      .innerJoin(tenders, eq(tenders.saleId, billAdvances.advanceSaleId))
      .where(and(inArray(billAdvances.billPaymentId, booked), eq(tenders.method, "card"))))
      if (chargeId !== null) charges.set(id, chargeId);
  const found = await findPaymentsByBillPayments(tx, [...charges.values()]);
  return new Map(
    [...charges].flatMap(([id, chargeId]) => {
      const card = found.get(chargeId);
      return card === undefined ? [] : [[id, card] as const];
    }),
  );
}
