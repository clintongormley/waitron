import { and, eq, gt, lte } from "drizzle-orm";
import { persons, type Transaction } from "@waitron/db";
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
  answeredBy: string,
  status: "booked" | "declined",
) {
  const target = and(eq(bookings.id, id), eq(bookings.departmentId, departmentId));
  const [answered] = await tx
    .update(bookings)
    .set({ status, answeredBy })
    .where(and(target, eq(bookings.status, "requested"), gt(bookings.arrivesAt, now.toISOString())))
    .returning({ id: bookings.id });
  if (answered) return;
  const row = await tx
    .select({ status: bookings.status, displayName: persons.displayName })
    .from(bookings)
    .leftJoin(persons, eq(persons.id, bookings.answeredBy))
    .where(target)
    .get();
  if (!row) throw new AppError("booking.not_found", { bookingId: id });
  if (row.displayName !== null) {
    throw new AppError("booking.already_answered", {
      by: { displayName: row.displayName },
      answer: row.status === "declined" ? "declined" : "accepted",
    });
  }
  throw new AppError("booking.invalid_transition", { bookingId: id });
}

export function acceptRequest(
  tx: Transaction,
  departmentId: string,
  id: string,
  now: Date,
  answeredBy: string,
) {
  return answerRequest(tx, departmentId, id, now, answeredBy, "booked");
}

export function declineRequest(
  tx: Transaction,
  departmentId: string,
  id: string,
  now: Date,
  answeredBy: string,
) {
  return answerRequest(tx, departmentId, id, now, answeredBy, "declined");
}

export function waitingRequests(tx: Transaction, departmentId?: string) {
  return bookingsWhere(
    tx,
    and(
      departmentId === undefined ? undefined : eq(bookings.departmentId, departmentId),
      eq(bookings.status, "requested"),
    )!,
  );
}
