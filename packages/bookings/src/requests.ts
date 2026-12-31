import { and, eq, gt, lte } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { bookingsWhere } from "./booking-rows.js";
import "./errors.js";
import { bookings } from "./schema/bookings.js";

export async function missRequests(tx: Transaction, now: Date) {
  const missed = await tx
    .update(bookings)
    .set({ status: "missed" })
    .where(and(eq(bookings.status, "requested"), lte(bookings.arrivesAt, now.toISOString())))
    .returning({ id: bookings.id });
  return missed.map(({ id }) => id);
}

async function answerRequest(
  tx: Transaction,
  departmentId: string,
  id: string,
  now: Date,
  status: "booked" | "declined",
) {
  const target = and(eq(bookings.id, id), eq(bookings.departmentId, departmentId));
  const [answered] = await tx
    .update(bookings)
    .set({ status })
    .where(and(target, eq(bookings.status, "requested"), gt(bookings.arrivesAt, now.toISOString())))
    .returning({ id: bookings.id });
  if (answered) return;
  const row = await tx.select({ status: bookings.status }).from(bookings).where(target).get();
  if (!row) throw new AppError("booking.not_found", { bookingId: id });
  throw new AppError("booking.invalid_transition", { bookingId: id });
}

export function acceptRequest(tx: Transaction, departmentId: string, id: string, now: Date) {
  return answerRequest(tx, departmentId, id, now, "booked");
}

export function declineRequest(tx: Transaction, departmentId: string, id: string, now: Date) {
  return answerRequest(tx, departmentId, id, now, "declined");
}

export function waitingRequests(tx: Transaction, departmentId: string) {
  return bookingsWhere(
    tx,
    and(eq(bookings.departmentId, departmentId), eq(bookings.status, "requested"))!,
  );
}
