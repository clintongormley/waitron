import { and, asc, eq } from "drizzle-orm";
import { bookings, bookingTables, readRetainedOnlineBookingSettings } from "@waitron/bookings";
import {
  bookingMailKinds,
  diningTables,
  floorZones,
  readVenue,
  type BookingMailKind,
  type Transaction,
} from "@waitron/db";
import { readContentLanguages } from "@waitron/menu";
import { cutWhole, matchLocale } from "@waitron/shared";
import { bookingEmail, type BookingEmail } from "@waitron/ui-core/email";
import type { Logger } from "./logger.js";
import type { MailLogo } from "./mail-brand.js";
import type { ClaimedMail, MailKindOwner } from "./mail-sender.js";
import { VENUE_SERVICE } from "./modules.js";
import { noticeImage, readNoticeLogo } from "./text-email.js";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { addressLines } from "./venue-address.js";

type Booking = typeof bookings.$inferSelect;

/** What a booking must still be for its email to be true. */
const STATUSES: Record<BookingMailKind, readonly Booking["status"][]> = {
  booking_confirmed: ["booked"],
  booking_changed: ["booked"],
  booking_requested: ["requested"],
  booking_declined: ["declined"],
  booking_missed: ["missed"],
  booking_cancelled: ["cancelled"],
  booking_reminder: ["booked"],
};
const LANGUAGES = ["en", "es", "ca", "ca-ES-valencia", "gl"] as const;
const NAME_MAX = 100;

interface BookingNotice {
  email: Omit<BookingEmail, "class" | "logo">;
  logo: MailLogo | null;
}

async function readFacts(
  tx: Transaction,
  booking: Booking,
  venue: Awaited<ReturnType<typeof readVenue>>,
  { params }: ClaimedMail,
  now: Date,
): Promise<BookingEmail["facts"]> {
  const { departmentId, wantedZoneId, chosenBy, contactName } = booking;
  const { doc: rules } = await readRetainedOnlineBookingSettings(tx, departmentId);
  const { phone } = await VENUE_SERVICE.readRetainedDepartmentReceipt(
    tx,
    { receiptLanguages: [] },
    departmentId,
  );
  const [held] = await tx
    .select({ zoneId: diningTables.zoneId })
    .from(bookingTables)
    .innerJoin(diningTables, eq(diningTables.id, bookingTables.tableId))
    .where(eq(bookingTables.bookingId, booking.id))
    .orderBy(asc(bookingTables.position))
    .limit(1);
  // Waitron may still move a guest who asked for no area to a table in another.
  const areaKept = wantedZoneId !== null || chosenBy === "person";
  const zoneId = held && areaKept ? held.zoneId : wantedZoneId;
  const [zone] = zoneId
    ? await tx
        .select({ name: floorZones.name })
        .from(floorZones)
        .where(and(eq(floorZones.id, zoneId), eq(floorZones.active, true)))
    : [];
  const changeUntil = new Date(Date.parse(booking.arrivesAt) - rules.lastChangeMinutes * 60_000);
  return {
    businessDay: booking.businessDay,
    arrival: booking.arrivesAt,
    ...(!booking.openEnded && { until: booking.untilAt }),
    party: booking.partySize,
    holdMinutes: rules.lateMinutes,
    guestName: cutWhole(contactName, NAME_MAX),
    ...(zone && { area: zone.name }),
    venueAddress: addressLines(venue).join(", "),
    venuePhone: phone ?? "",
    ...(changeUntil > now && { changeUntil: changeUntil.toISOString() }),
    ...(typeof params.message === "string" && { message: params.message }),
  };
}

/** The sender's owner of each email a booking's guest gets. */
export function bookingMails(log?: Logger): MailKindOwner<BookingNotice>[] {
  return bookingMailKinds.map((kind) => ({
    kind,
    deliveryRule: "invoice",
    retryDelaysMs: [60_000, 120_000, 240_000, 600_000],
    // The sender takes a time further off than this for a clock fault and sends at once. A reminder
    // waits for its booking, however far ahead.
    longestWaitMs: kind === "booking_reminder" ? Infinity : 600_000,
    async claim(tx, mail, now) {
      if (!mail.subjectId) return null;
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, mail.subjectId));
      if (!booking?.email || !STATUSES[kind].includes(booking.status)) return null;
      if (kind === "booking_reminder" && !mail.dedupeKey.endsWith(`:${booking.arrivesAt}`))
        return null;
      const venue = await readVenue(tx);
      const { defaultLanguage } = await readContentLanguages(tx, venue.invoiceLocales[0]!);
      const languages = [booking.language ?? defaultLanguage, defaultLanguage];
      return {
        recipient: booking.email,
        prepared: {
          email: {
            displayName: venue.name,
            locale: matchLocale(
              languages.map((range, index) => ({ range, weight: 1, index })),
              LANGUAGES,
              "en",
            ),
            timeZone: venue.timeZone,
            facts: await readFacts(tx, booking, venue, mail, now),
          },
          logo: await readNoticeLogo(tx, log),
        },
      };
    },
    async compose({ email, logo }, mail) {
      const image = await noticeImage(logo, log);
      return {
        ...bookingEmail(SERVER_THEME_DEFAULTS, {
          ...email,
          class: kind,
          ...(image && { logo: image.size }),
        }),
        ...(image && { attachments: [image.attachment] }),
        staffNotice: { ...email, class: kind, expiresAt: mail.notAfter },
      };
    },
    async settle() {},
  }));
}
