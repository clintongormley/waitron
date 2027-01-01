import { departments, readVenueClock, type Transaction } from "@waitron/db";
import type { BookingAdvanceServices, CoreServices, DescribedAdvance } from "@waitron/module";
import {
  AppError,
  businessDayBounds,
  formatClockTime,
  type BusinessDayBounds,
  type BusinessDayClock,
} from "@waitron/shared";
import { asc, eq, inArray, or } from "drizzle-orm";
import { bookingsWhere } from "./booking-rows.js";
import type { Booking } from "./bookings.js";
import { bookingsWithFailedEmail } from "./online/guest-mail.js";
import { sittingAt } from "./online/arrival-times.js";
import { readPaintedDay, type DepartmentDay } from "./online/painted-day.js";
import { readLateAt } from "./online/settings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

export type BookingPayment = DescribedAdvance;

export type ListedBooking = Booking & {
  payments: BookingPayment[];
  seatDay?: BusinessDayBounds;
  emailFailed?: true;
  /** The instant it is late from; null unless booked. */
  lateAt: string | null;
};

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

async function withFailedEmails<T extends Booking>(
  tx: Transaction,
  rows: T[],
): Promise<(T & { emailFailed?: true })[]> {
  const failed = await bookingsWithFailedEmail(
    tx,
    rows.filter((row) => row.email).map((row) => row.id),
  );
  return rows.map((row) => (failed.has(row.id) ? { ...row, emailFailed: true } : row));
}

async function listed(
  tx: Transaction,
  rows: Booking[],
  core: Pick<BookingAdvanceServices, "describeAdvances">,
  clock?: BusinessDayClock,
): Promise<ListedBooking[]> {
  const paid = await withPayments(tx, await withSeatDays(tx, rows, clock), core);
  const lateAt = await readLateAt(tx);
  return (await withFailedEmails(tx, paid)).map((row) => ({
    ...row,
    lateAt: lateAt(row),
  }));
}

export async function listBookings(
  tx: Transaction,
  { date, clock }: { date: string; clock?: BusinessDayClock },
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking[]> {
  return listed(tx, await bookingsOnDay(tx, date), core, clock);
}

export async function bookingsDiary(
  tx: Transaction,
  businessDay: string,
  core: Pick<CoreServices, "bookingRoom" | "bookingAdvances">,
  tables: boolean,
) {
  const clock = await readVenueClock(tx);
  const rows = await listBookings(tx, { date: businessDay, clock }, core.bookingAdvances);
  const bookedIds = [...new Set(rows.map((row) => row.departmentId))];
  const booked = inArray(departments.id, bookedIds);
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
  const painted = new Map<string, DepartmentDay | null>();
  for (const id of bookedIds) painted.set(id, await readPaintedDay(tx, id, businessDay));
  const arrivals = rows.map((row) => {
    const { name, periods } = days.get(row.departmentId)!;
    const at = Date.parse(row.arrivesAt);
    const day = painted.get(row.departmentId);
    const period = periods.find((p) => p.startsAt.getTime() <= at && at < p.endsAt.getTime());
    const serviceStart = period ? formatClockTime(period.startsAt, clock.timeZone) : null;
    return {
      ...row,
      diary: {
        timeZone: clock.timeZone,
        department: name,
        period: period?.name ?? null,
        periodStart: period?.startsAt.toISOString(),
        sitting: day ? sittingAt(day, row.bookingTime, serviceStart) : null,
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
  const [row] = await listed(tx, await bookingsWhere(tx, eq(bookings.id, id)), core);
  if (!row) throw new AppError("booking.not_found", { bookingId: id });
  return row;
}
