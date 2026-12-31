import { and, eq, sql } from "drizzle-orm";
import { billAdvances, billPayments, type Transaction } from "@waitron/db";
import type { CustomerBookings, CustomerBookingPayment } from "@waitron/module";
import { AppError, centsToDecimal } from "@waitron/shared";

import { checkZones } from "./zone-access.js";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { advancesUsedElsewhere } from "./booking-advance-left.js";

export async function bookingReleaseDetail(
  tx: Transaction,
  seat: CustomerBookings,
  workingOrderId: string,
  bookingId: string,
) {
  const onBill = await tx
    .select({
      advanceSaleId: billAdvances.advanceSaleId,
      billPaymentId: billPayments.id,
      applied: billPayments.applied,
      requestedBy: billPayments.requestedBy,
      source: billPayments.source,
      deviceId: billPayments.deviceId,
      receivedAt: billPayments.receivedAt,
    })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .where(
      and(
        eq(billPayments.workingOrderId, workingOrderId),
        eq(billPayments.method, "booking_advance"),
      ),
    );
  const { bookingOf } = await seat.find(
    tx,
    onBill.map((payment) => payment.advanceSaleId),
  );
  const payments = onBill.filter((p) => bookingOf.get(p.advanceSaleId) === bookingId);
  const ids = payments.map((payment) => payment.advanceSaleId);
  if (!ids.length || (await advancesUsedElsewhere(tx, ids)).size > 0)
    throw new AppError("booking.payments_changed", {});
  return { bookingId, payments };
}

export async function bookingMove(
  tx: Transaction,
  session: Parameters<typeof checkZones>[1],
  payments: CustomerBookingPayment[],
) {
  if (payments.some((p) => p.waiting)) return;
  const ids = payments.filter((p) => p.usedOn?.countsOnOpenBill).map((p) => p.saleId);
  if (!ids.length || (await advancesUsedElsewhere(tx, ids)).size) return;
  const { rows } = await tx.execute<{
    id: string;
    revision: number;
    sale: string;
    applied: number;
  }>(sql`
    select o.id, o.revision, a.advance_sale_id sale, p.applied
    from bill_advances a join bill_payments p on p.id = a.bill_payment_id
    join working_orders o on o.id = p.working_order_id
    left join sale_reissues r on r.original_sale_id = a.advance_sale_id
    where a.advance_sale_id in (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    )})
      and (o.status = 'open' or (o.status = 'placed' and o.party_id is null)) and o.before_restore = 0 and o.reopened_from is null
      and not exists (select 1 from bill_reopenings where working_order_id = o.id)
      and not exists (select 1 from sales where working_order_id = o.id)
      and p.tip = 0 and p.held = 0 and p.state = 'received'
      and not exists (select 1 from bill_payments where working_order_id = o.id
        and state in ('pending','received') and method <> 'booking_advance')
      and not exists (select 1 from refunds where bill_payment_id = p.id
        or (sale_id in (a.advance_sale_id, r.invoice_sale_id) and state = 'pending'))
      and not exists (select 1 from invoice_corrections where state = 'open'
        and original_sale_id in (a.advance_sale_id, r.invoice_sale_id))
      and not exists (select 1 from sale_lines where deducts_sale_id = a.advance_sale_id)`);
  const first = rows[0];
  if (!first || rows.length !== ids.length || rows.some((row) => row.id !== first.id)) return;
  try {
    await checkZones(tx, session, [{ orderId: first.id }]);
  } catch (error) {
    if (error instanceof AppError && error.code === "service_zone.not_allowed") return;
    throw error;
  }
  const own = await advanceOwnGroups(tx, ids);
  const group = rows.map((row) => ({ saleId: row.sale, left: centsToDecimal(row.applied) }));
  if (group.some((p) => own.get(p.saleId)?.gross !== p.left)) return;
  return { fromOrderId: first.id, fromRevision: first.revision, payments: group };
}
