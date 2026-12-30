import { readBookingPayments } from "@waitron/bookings";
import type { Transaction } from "@waitron/db";
import type { BookingAdvanceServices, CustomerBooking, CustomerBookings } from "@waitron/module";
import { requireBodyUuid } from "@waitron/server-kit";
import { AppError, decimalToCents, saleId as brandSaleId } from "@waitron/shared";
import { correctionPaymentSales, refundIdsOn } from "./correction-payments.js";
import { partSubmissionId, readStoredGiveBack, type GiveBackWrite } from "./give-back-press.js";
import { fingerprint } from "./parties.js";

export function bookingCardRequest(id: string, body: Record<string, unknown>) {
  const payments = readBookingPayments(body.payments);
  const payment = payments[0];
  if (!payment || payments.length !== 1 || body.deposit !== "give_back")
    throw new AppError("booking.payments_changed", {});
  const { amount, invoiceNumber } = payment;
  const saleId = brandSaleId(payment.saleId);
  const way = requireBodyUuid(body.tenderId, "tenderId").toLowerCase();
  const submissionId = requireBodyUuid(body.submissionId, "submissionId").toLowerCase();
  const print = fingerprint({ bookingId: id, payment, way });
  const part = { kind: "correction" as const, amount, way, lineIds: [] };
  // Only the correction and its card refund are written. Keep the two unused
  // slots separate so the receipt reader never counts that refund twice.
  const ask: GiveBackWrite = {
    request: { purpose: "goodwill", amount, extra: "0.00", way },
    ids: {
      correction: submissionId,
      leg: submissionId,
      refund: partSubmissionId(submissionId, 1),
      extra: partSubmissionId(submissionId, 2),
    },
    expected: [{ ...part, amount: decimalToCents(amount) }],
    reasonId: submissionId,
    note: invoiceNumber,
    manualConfirmed: false,
    refundsSeen: [],
  };
  function checkResend(stored: Awaited<ReturnType<typeof readStoredGiveBack>>) {
    if (stored?.correction?.fingerprint !== print)
      throw new AppError("submission.id_reused", { submissionId });
  }
  async function check(
    tx: Transaction,
    seat: CustomerBookings,
    booking: CustomerBooking,
    core: BookingAdvanceServices,
  ) {
    const [row] = await seat.withPayments(tx, [booking], core);
    const waiting = row!.payments.filter((p) => p.waiting || p.correctionDue);
    const [current] = waiting;
    if (
      booking.status !== "booked" ||
      waiting.length !== 1 ||
      current?.saleId !== saleId ||
      current.left !== amount ||
      current.invoiceNumber !== invoiceNumber ||
      current.originalCard?.tenderId !== way ||
      (await seat.pendingReaderPayment(tx, id))
    )
      throw new AppError("booking.payments_changed", {});
    ask.refundsSeen = await refundIdsOn(tx, await correctionPaymentSales(tx, saleId));
  }
  return { ask, part, payment, print, check, checkResend, saleId, submissionId };
}
