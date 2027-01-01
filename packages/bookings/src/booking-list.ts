import { departments, readVenueClock, type Transaction } from "@waitron/db";
import type { BookingAdvanceServices, CoreServices, DescribedAdvance } from "@waitron/module";
import {
  AppError,
  businessDayBounds,
  type BusinessDayBounds,
  type BusinessDayClock,
} from "@waitron/shared";
import { asc, eq, inArray, or } from "drizzle-orm";
import { bookingsWhere } from "./booking-rows.js";
import type { Booking } from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

export type BookingPayment = DescribedAdvance;

export type ListedBooking = Booking & { payments: BookingPayment[]; seatDay?: BusinessDayBounds };

export function bookingsOnDay(tx: Transaction, date: string) {
  return bookingsWhere(tx, eq(bookings.businessDay, date));
}

/** `rows` in their order, each with its payments. */
export async function withPayments<T extends { id: string }>(
  tx: Transaction,
  rows: readonly T[],
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<(T & { payments: BookingPayment[] })[]> {
  const links =
    rows.length === 0
      ? []
      : await tx
          .select({
            bookingId: bookingAdvances.bookingId,
            saleId: bookingAdvances.advanceSaleId,
          })
          .from(bookingAdvances)
          .where(
            inArray(
              bookingAdvances.bookingId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
  const described =
    links.length === 0
      ? []
      : await core.describeAdvances(
          tx,
          links.map((link) => link.saleId),
        );
  const payments = new Map<string, BookingPayment[]>();
  links.forEach((link, i) => {
    payments.set(link.bookingId, [...(payments.get(link.bookingId) ?? []), described[i]!]);
  });
  return rows.map((row) => ({ ...row, payments: payments.get(row.id) ?? [] }));
}

export async function withSeatDays(
  tx: Transaction,
  rows: Booking[],
  venueClock?: BusinessDayClock,
) {
  if (!rows.some((row) => row.status === "booked")) return rows;
  const clock = venueClock ?? (await readVenueClock(tx));
  const days = new Map<string, BusinessDayBounds>();
  return rows.map((row) => {
    if (row.status !== "booked") return row;
    const seatDay = days.get(row.businessDay) ?? businessDayBounds(clock, row.businessDay);
    days.set(row.businessDay, seatDay);
    return { ...row, seatDay };
  });
}

export async function listBookings(
  tx: Transaction,
  { date, clock }: { date: string; clock?: BusinessDayClock },
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking[]> {
  const rows = await bookingsOnDay(tx, date);
  return withPayments(tx, await withSeatDays(tx, rows, clock), core);
}

export async function bookingsDiary(
  tx: Transaction,
  businessDay: string,
  core: Pick<CoreServices, "bookingRoom" | "bookingAdvances">,
  tables: boolean,
) {
  const clock = await readVenueClock(tx);
  const rows = await listBookings(tx, { date: businessDay, clock }, core.bookingAdvances);
  const booked = inArray(departments.id, [...new Set(rows.map((row) => row.departmentId))]);
  const names = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(tables ? or(eq(departments.active, true), booked) : booked)
    .orderBy(asc(departments.name));
  type Day = Awaited<ReturnType<CoreServices["bookingRoom"]["day"]>>;
  const days = new Map<string, Day & { id: string; name: string }>();
  for (const { id, name } of names) {
    const day = await core.bookingRoom.day(tx, { departmentId: id, businessDay });
    days.set(id, { id, name, ...day });
  }
  const arrivals = rows.map((row) => {
    const { name, periods } = days.get(row.departmentId)!;
    const at = Date.parse(row.arrivesAt);
    const period = periods.find((p) => p.startsAt.getTime() <= at && at < p.endsAt.getTime());
    return {
      ...row,
      diary: {
        timeZone: clock.timeZone,
        department: name,
        period: period?.name ?? null,
        periodStart: period?.startsAt.toISOString(),
      },
    };
  });
  return { bookings: arrivals, timeZone: clock.timeZone, rooms: [...days.values()] };
}

/** One booking as {@link listBookings} gives it. */
export async function readListedBooking(
  tx: Transaction,
  id: string,
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking> {
  const found = await bookingsWhere(tx, eq(bookings.id, id));
  const [row] = await withPayments(tx, await withSeatDays(tx, found), core);
  if (!row) throw new AppError("booking.not_found", { bookingId: id });
  return row;
}
