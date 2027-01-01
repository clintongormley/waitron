import { readVenueClock, readVenueSettings, type Transaction } from "@waitron/db";
import type { BookingPlace } from "@waitron/module";

import { VENUE_SERVICE } from "../modules.js";
import { addressLines } from "../venue-address.js";

/** The venue as a guest reads it, with the department's own phone, also once that is deleted. */
export async function guestVenue(
  tx: Transaction,
  departmentId: string,
): Promise<BookingPlace["venue"]> {
  const { doc } = await readVenueSettings(tx);
  const { timeZone } = await readVenueClock(tx);
  const { phone } = await VENUE_SERVICE.readRetainedDepartmentReceipt(
    tx,
    { receiptLanguages: [] },
    departmentId,
  );
  return {
    name: doc.name,
    phone: phone || null,
    address: addressLines(doc).join(", ") || null,
    timeZone,
  };
}
