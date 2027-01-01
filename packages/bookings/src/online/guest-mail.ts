import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import {
  bookingMailKinds,
  cancelMail,
  enqueueMail,
  isBookingMail,
  newId,
  outgoingMail,
  readVenueClock,
  reopenMail,
  type BookingMailKind,
  type Transaction,
} from "@waitron/db";
import { businessDayBounds } from "@waitron/shared";
import { addDays, serviceMinuteInstant } from "@waitron/venue-service";
import { bookings } from "../schema/bookings.js";

const DAY_MS = 86_400_000;
const REMINDER_TIME = "10:00";

/**
 * Queues the guest's email about what has just happened to their booking, in place of any still
 * waiting, which would now tell them something untrue; a reminder of the same arrival stays. A
 * repeated call sends the email again, so call it once for each event. Nothing without an email
 * address. A cancellation is queued before the status is saved, since a party already seated is
 * told nothing.
 */
export async function queueBookingEmail(
  tx: Transaction,
  bookingId: string,
  kind: Exclude<BookingMailKind, "booking_reminder">,
  { now, message }: { now: Date; message?: string },
): Promise<void> {
  const [booking] = await tx
    .select({
      email: bookings.email,
      status: bookings.status,
      businessDay: bookings.businessDay,
      arrivesAt: bookings.arrivesAt,
    })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  if (!booking?.email) return;
  const arrival = new Date(booking.arrivesAt);
  const reminds = kind === "booking_confirmed" || kind === "booking_changed";
  const reminderKey = `booking_reminder:${bookingId}:${arrival.toISOString()}`;
  await cancelWaiting(tx, bookingId, now, reminds ? reminderKey : undefined);

  let notAfter = arrival;
  if (kind === "booking_cancelled") {
    if (booking.status === "seated") return;
    // A late party is told its table is gone; staff tidying an earlier day email nobody.
    notAfter = new Date(businessDayBounds(await readVenueClock(tx), booking.businessDay).endAt);
  } else if (kind === "booking_declined" || kind === "booking_missed")
    notAfter = new Date(Math.max(arrival.getTime(), now.getTime() + DAY_MS));
  if (notAfter <= now) return;
  const text = message?.trim();
  await enqueueMail(tx, {
    kind,
    dedupeKey: `${kind}:${bookingId}:${newId()}`,
    subjectId: bookingId,
    params: text ? { message: text } : {},
    notAfter,
    now,
  });
  if (reminds) await queueReminder(tx, bookingId, reminderKey, booking.businessDay, arrival, now);
}

async function cancelWaiting(
  tx: Transaction,
  bookingId: string,
  now: Date,
  keep?: string,
): Promise<void> {
  const waiting = await tx
    .select({ key: outgoingMail.dedupeKey })
    .from(outgoingMail)
    .where(
      and(
        eq(outgoingMail.subjectId, bookingId),
        inArray(outgoingMail.kind, bookingMailKinds),
        isNull(outgoingMail.finishedAt),
      ),
    );
  for (const { key } of waiting) if (key !== keep) await cancelMail(tx, key, now);
}

async function queueReminder(
  tx: Transaction,
  bookingId: string,
  dedupeKey: string,
  businessDay: string,
  arrival: Date,
  now: Date,
): Promise<void> {
  const { timeZone } = await readVenueClock(tx);
  const at = serviceMinuteInstant(timeZone, addDays(businessDay, -1), REMINDER_TIME, 0, now);
  if (at <= now) return;
  const times = { nextAttemptAt: at, notAfter: arrival };
  const { queued } = await enqueueMail(tx, {
    kind: "booking_reminder",
    dedupeKey,
    subjectId: bookingId,
    ...times,
    now,
  });
  // A booking moved away and back finds its first reminder, cancelled by the move.
  if (!queued) await reopenMail(tx, dedupeKey, times);
}

/** The emails that decide `bookingsWithFailedEmail`, the last to end coming last. */
export function endedBookingMail(tx: Transaction, bookingIds: string[]) {
  return tx
    .select({ bookingId: bookings.id, status: outgoingMail.status })
    .from(outgoingMail)
    .innerJoin(bookings, eq(bookings.id, outgoingMail.subjectId))
    .where(
      and(
        isBookingMail(outgoingMail.kind),
        inArray(outgoingMail.subjectId, bookingIds),
        isNotNull(outgoingMail.finishedAt),
        ne(outgoingMail.status, "cancelled"),
        or(ne(outgoingMail.kind, "booking_reminder"), ne(outgoingMail.status, "expired")),
        or(
          ne(outgoingMail.status, "rejected"),
          isNull(outgoingMail.recipient),
          eq(outgoingMail.recipient, bookings.email),
        ),
      ),
    )
    .orderBy(asc(outgoingMail.finishedAt), asc(outgoingMail.seq));
}

/**
 * Those of `bookingIds` whose last email to end was refused for good or ran out of time. One whose
 * outcome is unknown may have arrived, so it is not counted as undelivered. An expired reminder and
 * a refusal at an address since changed are passed over.
 */
export async function bookingsWithFailedEmail(
  tx: Transaction,
  bookingIds: string[],
): Promise<Set<string>> {
  if (!bookingIds.length) return new Set();
  const ended = await endedBookingMail(tx, bookingIds);
  const last = new Map(ended.map(({ bookingId, status }) => [bookingId, status]));
  return new Set(
    [...last].flatMap(([id, status]) =>
      status === "rejected" || status === "expired" ? [id] : [],
    ),
  );
}
