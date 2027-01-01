import { departments, floorZones, withRecoverableWrite, type Transaction } from "@waitron/db";
import type { BookingGuestSaves, OfferedBookingTime } from "@waitron/module";
import { AppError, hasCode } from "@waitron/shared";
import { eq } from "drizzle-orm";
import "../errors.js";
import { readListedBooking } from "../booking-list.js";
import {
  advanceStatus,
  createBooking,
  getBooking,
  updateBooking,
  type Booking,
} from "../bookings.js";
import { arrangeAfterClosure } from "../routes.js";
import type { GuestPlaces } from "../settle-room.js";
import { venueWallClockAt } from "../wall-clock.js";
import { queueBookingEmail } from "./guest-mail.js";
import { alternatives, checkOffer } from "./read-offer.js";
import { guestRules, readAddressed } from "./settings.js";
import { partOf } from "./time-rows.js";

const CLOSED_BY_GUEST = { booked: "cancelled", requested: "withdrawn" } as const;

function guestCancelsTo({ status, untilAt }: Booking, now: Date) {
  if (status !== "booked" && status !== "requested") return undefined;
  return now.getTime() < Date.parse(untilAt) ? CLOSED_BY_GUEST[status] : undefined;
}

export function changeableUntil(
  { status, arrivesAt }: Pick<Booking, "status" | "arrivesAt">,
  now: Date,
  lastChangeMinutes: number | null,
) {
  if (lastChangeMinutes === null) return null;
  const until = new Date(Date.parse(arrivesAt) - lastChangeMinutes * 60_000);
  return status === "booked" && now < until ? until.toISOString() : null;
}

const asksStaff = ({ asks, asksLimit }: OfferedBookingTime) => ({ asksStaff: { asks, asksLimit } });

const noTable = new Error("no table for the guest's booking");

/** Undoes what `save` stored when it throws `noTable`, or meets a table that left service or the
 * department, or whose area is closed then. */
const savedOrFull = <T>(tx: Transaction, save: () => Promise<T>) =>
  withRecoverableWrite(tx, save, (error) => {
    if (
      error === noTable ||
      (error instanceof AppError &&
        (hasCode(error, "table.not_found") || hasCode(error, "booking.zone_closed")))
    )
      return "full" as const;
    throw error;
  });

/** The guest's own tables where they still serve, else any in the areas offered. */
async function savedInOrder<T>(
  tx: Transaction,
  { zoneIds, stays }: OfferedBookingTime,
  save: (guest: GuestPlaces) => Promise<T>,
) {
  // One search through several areas can run out of steps where one through a single area does not.
  const areas = zoneIds.length > 1 ? [zoneIds, ...zoneIds.map((id) => [id])] : [zoneIds];
  const tries = areas.map((area) => ({ zoneIds: area, stays: false }));
  if (stays) tries.unshift({ zoneIds, stays });
  for (const guest of tries) {
    const saved = await savedOrFull(tx, () => save(guest));
    if (saved !== "full") return saved;
  }
  return "full";
}

export const BOOKINGS_GUEST_SAVES: BookingGuestSaves = {
  async link(tx, id) {
    const booking = await getBooking(tx, id);
    if (!booking) return null;
    return booking.email ? { businessDay: booking.businessDay } : "erased";
  },

  async read(tx, id, now, core) {
    const booking = await readListedBooking(tx, id, core);
    const { departmentId, businessDay, bookingDate } = booking;
    const rules = await guestRules(tx, departmentId);
    if (!rules) return null;
    const [department] = await tx
      .select({ name: departments.name })
      .from(departments)
      .where(eq(departments.id, departmentId));
    const time = booking.bookingTime.slice(0, 5);
    const { arrivesAt, untilAt, openEnded, wantedZoneId } = booking;
    const [zone] =
      wantedZoneId === null
        ? []
        : await tx
            .select({ id: floorZones.id, name: floorZones.name })
            .from(floorZones)
            .where(eq(floorZones.id, wantedZoneId));
    return {
      departmentId,
      status: booking.status,
      name: booking.contactName,
      party: booking.partySize,
      zone: zone ?? null,
      businessDay,
      date: bookingDate,
      time,
      part: partOf(businessDay, bookingDate, time),
      until: openEnded ? null : (await venueWallClockAt(tx, new Date(untilAt))).time,
      open_ended: openEnded,
      arrivesAt,
      untilAt: openEnded ? null : untilAt,
      changeUntil: changeableUntil(booking, now, rules.lastChangeMinutes),
      canCancel: guestCancelsTo(booking, now) !== undefined,
      hasPayment: booking.payments.some(({ waiting }) => waiting),
      lateMinutes: rules.lateMinutes,
      address: rules.address,
      department: department!.name,
    };
  },

  async cancel(tx, id, now) {
    const booking = await getBooking(tx, id);
    if (!booking) throw new AppError("booking.not_found", { bookingId: id });
    if (booking.status === "cancelled" || booking.status === "withdrawn") return { freed: false };
    const to = guestCancelsTo(booking, now);
    if (!to) return "not_cancellable";
    if (to === "cancelled") await queueBookingEmail(tx, id, "booking_cancelled", { now });
    await advanceStatus(tx, id, [booking.status], to);
    return { freed: booking.tables.some((table) => table.id !== null) };
  },

  async book(tx, { guest, kind, ...ask }, offer, room, now) {
    const offered = await offer(tx, room, ask, now);
    if (typeof offered === "string") return offered;
    if (kind === "booking" && offered.asks !== null) return asksStaff(offered);
    return savedInOrder(tx, offered, async (places) => {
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
          guest: places,
          online: {
            status: offered.asks === null ? "booked" : "requested",
            asks: offered.asks,
            asksLimit: offered.asksLimit,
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
      const mail = offered.asks === null ? "booking_confirmed" : "booking_requested";
      await queueBookingEmail(tx, saved.id, mail, { now });
      return saved;
    });
  },

  async change(tx, id, ask, offer, room, now) {
    const booking = await getBooking(tx, id);
    if (!booking) throw new AppError("booking.not_found", { bookingId: id });
    const { departmentId } = booking;
    const rules = await guestRules(tx, departmentId);
    if (rules?.lastChangeMinutes == null) return "not_changeable";
    if (
      booking.status === "booked" &&
      booking.partySize === ask.party &&
      booking.wantedZoneId === ask.zoneId &&
      booking.bookingDate === ask.date &&
      booking.bookingTime.slice(0, 5) === ask.time
    )
      return { changed: false };
    if (!changeableUntil(booking, now, rules.lastChangeMinutes)) return "not_changeable";
    const offered = await offer(tx, room, { ...ask, departmentId, changing: id }, now);
    if (typeof offered === "string") return offered;
    if (offered.asks !== null) return asksStaff(offered);
    return savedInOrder(tx, offered, async (places) => {
      const served = await updateBooking(
        tx,
        id,
        {
          tables: places.stays ? undefined : null,
          guest: places,
          departmentId,
          zoneId: ask.zoneId,
          partySize: ask.party,
          bookingDate: offered.date,
          bookingTime: offered.time,
          kept: { untilAt: offered.untilAt.toISOString(), openEnded: offered.until === null },
        },
        undefined,
        room,
        now,
      );
      if (!served) throw noTable;
      return { changed: true };
    });
  },

  checkOffer,
  alternatives,

  async departmentAt(tx, address) {
    const { doc, known } = await readAddressed(tx);
    return known.find(({ id }) => doc[id]!.address === address)?.id ?? null;
  },

  arrange: arrangeAfterClosure,
};
