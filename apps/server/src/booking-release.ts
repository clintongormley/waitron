import { and, eq } from "drizzle-orm";
import { billAdvances, billPayments, type Transaction } from "@waitron/db";
import type { CustomerBookings } from "@waitron/module";
import { AppError } from "@waitron/shared";

import { advancesUsedElsewhere } from "./booking-advance-left.js";

export async function bookingReleaseDetail(
  tx: Transaction,
  seat: CustomerBookings,
  workingOrderId: string,
  bookingId: string,
) {
  const payments = await tx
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
  const ids = payments.map((payment) => payment.advanceSaleId);
  const { bookingOf } = await seat.find(tx, ids);
  if (
    !ids.length ||
    ids.some((id) => bookingOf.get(id) !== bookingId) ||
    (await advancesUsedElsewhere(tx, ids)).size > 0
  )
    throw new AppError("booking.payments_changed", {});
  return { bookingId, payments };
}
