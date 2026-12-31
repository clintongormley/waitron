import { floorZones, withRecoverableWrite } from "@waitron/db";
import type { BookingGuestSaves } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { eq } from "drizzle-orm";
import "../errors.js";
import {
  advanceStatus,
  createBooking,
  getBooking,
  readListedBooking,
  type Booking,
} from "../bookings.js";
import { arrangeAfterClosure } from "../routes.js";
import { venueWallClockAt } from "../wall-clock.js";

const CLOSED_BY_GUEST = { booked: "cancelled", requested: "withdrawn" } as const;

function guestCancelsTo({ status, untilAt }: Booking, now: Date) {
  if (status !== "booked" && status !== "requested") return undefined;
  return now.getTime() < Date.parse(untilAt) ? CLOSED_BY_GUEST[status] : undefined;
}

export const BOOKINGS_GUEST_SAVES: BookingGuestSaves = {
  async link(tx, id) {
    const booking = await getBooking(tx, id);
    if (!booking) return null;
    return booking.email ? { businessDay: booking.businessDay } : "erased";
  },

  async read(tx, id, now, { lastChangeMinutes }, core) {
    const booking = await readListedBooking(tx, id, core);
    const { status, arrivesAt, untilAt, openEnded, wantedZoneId } = booking;
    const [zone] =
      wantedZoneId === null
        ? []
        : await tx
            .select({ id: floorZones.id, name: floorZones.name })
            .from(floorZones)
            .where(eq(floorZones.id, wantedZoneId));
    const changeUntil = new Date(Date.parse(arrivesAt) - lastChangeMinutes * 60_000);
    return {
      status,
      name: booking.contactName,
      party: booking.partySize,
      zone: zone ?? null,
      businessDay: booking.businessDay,
      date: booking.bookingDate,
      time: booking.bookingTime.slice(0, 5),
      until: openEnded ? null : (await venueWallClockAt(tx, new Date(untilAt))).time,
      open_ended: openEnded,
      arrivesAt,
      untilAt: openEnded ? null : untilAt,
      changeUntil: status === "booked" && now < changeUntil ? changeUntil.toISOString() : null,
      canCancel: guestCancelsTo(booking, now) !== undefined,
      hasPayment: booking.payments.some(({ waiting }) => waiting),
    };
  },

  async cancel(tx, id, now) {
    const booking = await getBooking(tx, id);
    if (!booking) throw new AppError("booking.not_found", { bookingId: id });
    if (booking.status === "cancelled" || booking.status === "withdrawn") return { freed: false };
    const to = guestCancelsTo(booking, now);
    if (!to) return "not_cancellable";
    await advanceStatus(tx, id, [booking.status], to);
    return { freed: booking.tables.some((table) => table.id !== null) };
  },

  async book(tx, { guest, ...ask }, offer, room, now) {
    const offered = await offer(tx, room, ask, now);
    if (typeof offered === "string") return offered;
    const noTable = new Error("no table for the guest's booking");
    return withRecoverableWrite(
      tx,
      async () => {
        const saved = await createBooking(
          tx,
          {
            departmentId: ask.departmentId,
            zoneId: ask.zoneId,
            bookingDate: offered.date,
            bookingTime: offered.time,
            partySize: ask.party,
            contactName: guest.name,
            contactPhone: guest.phone,
            notes: guest.note ?? undefined,
            createdBy: null,
            online: {
              status: offered.asks === null ? "booked" : "requested",
              untilAt: offered.untilAt.toISOString(),
              openEnded: offered.until === null,
              email: guest.email,
              allergens: guest.allergens,
              language: guest.language,
            },
          },
          undefined,
          room,
          now,
        );
        if (!(await getBooking(tx, saved.id))!.tables.length) throw noTable;
        return saved;
      },
      (error) => {
        if (error === noTable) return "full" as const;
        throw error;
      },
    );
  },

  arrange: arrangeAfterClosure,
};
