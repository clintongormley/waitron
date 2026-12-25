import { t } from "../i18n/t.js";

let takesBookings = false;

/** Set from each setup read, as `setVenueMode` is. It redraws nothing itself. */
export function setTakesBookings(on: boolean): void {
  takesBookings = on;
}

/** The screen's name on itself and in More. */
export function findBillName(): string {
  return t(takesBookings ? "find_bill.open_bookings" : "find_bill.open");
}

/** The search field over the bills on All zones, which opens the screen. */
export function findBillFieldName(): string {
  return t(takesBookings ? "find_bill.open_bookings" : "find_bill.title");
}
