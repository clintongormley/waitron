import type { BookingChange, FoundBooking } from "../api/find-bill-types.js";

export const NO_TABLE = "none";

export type Draft = {
  bookingDate: string;
  bookingTime: string;
  partySize: number;
  tableId: string;
};
export const draftOf = (booking: FoundBooking): Draft => ({
  bookingDate: booking.bookingDate,
  bookingTime: booking.bookingTime.slice(0, 5),
  partySize: booking.partySize,
  tableId: booking.tableId ?? NO_TABLE,
});

export function changeOf(booking: FoundBooking, draft: Draft): BookingChange {
  const saved = draftOf(booking);
  const { bookingDate, bookingTime, partySize, tableId } = draft;
  const moved = bookingDate !== saved.bookingDate || bookingTime !== saved.bookingTime;
  return {
    ...(moved && { bookingDate, bookingTime }),
    ...(partySize !== saved.partySize && { partySize }),
    ...(tableId !== saved.tableId && { tableId: tableId === NO_TABLE ? null : tableId }),
  };
}

export const sameDraft = (a: Draft, b: Draft) =>
  (Object.keys(a) as (keyof Draft)[]).every((key) => a[key] === b[key]);
