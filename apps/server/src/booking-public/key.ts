import type { KeyRing } from "@waitron/credentials";
import { readVenueClock, type Transaction } from "@waitron/db";
import type { BookingGuestSaves } from "@waitron/module";
import { addDay, businessDayAt } from "@waitron/shared";

import { orderingSecret, packId, signPass, unpackId, verifiedPassBody } from "../guest-visit.js";

export async function createBookingKey(tx: Transaction, ring: KeyRing, bookingId: string) {
  const body = packId(bookingId).toString("base64url");
  return signPass(tx, await orderingSecret(tx, ring), "booking-key", body);
}

export async function authenticateBookingKey(
  tx: Transaction,
  ring: KeyRing,
  saves: Pick<BookingGuestSaves, "link">,
  key: string,
  now: Date,
): Promise<
  | { bookingId: string }
  | { status: 401; error: "pass.invalid" }
  | { status: 410; error: "booking.link_ended" }
> {
  const body = await verifiedPassBody(tx, ring, "booking-key", key);
  const bookingId = body && unpackId(Buffer.from(body, "base64url"));
  const link = bookingId ? await saves.link(tx, bookingId) : null;
  if (!bookingId || !link) return { status: 401, error: "pass.invalid" };
  if (
    link === "erased" ||
    businessDayAt(await readVenueClock(tx), now) > addDay(link.businessDay, 1)
  )
    return { status: 410, error: "booking.link_ended" };
  return { bookingId };
}
