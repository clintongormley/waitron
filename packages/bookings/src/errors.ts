// Makes TypeScript augment the real "@waitron/shared" rather than declare a new ambient module.
import "@waitron/shared";

declare module "@waitron/shared" {
  interface ErrorParams {
    /** `bookingId` is the caller's own id, not a secret. */
    "booking.not_found": { bookingId: string };
    "booking.invalid":
      { partySize: number } | { field: "contactName" | "bookingTime" | "until" | "zoneId" };
    "booking.already_answered": { by: { displayName: string }; answer: "accepted" | "declined" };
    /** A lifecycle move the reservation's status does not allow. */
    "booking.invalid_transition": { bookingId: string };
    /** The waiting payments a No-show or Cancel credits, or the one Refund… gives back, are not as its
     * confirmation named them; or a payment waits when a till cancels the booking. */
    "booking.payments_changed": Record<string, never>;
    "booking.department_required": Record<string, never>;
    "booking.tables_in_different_zones": {
      field: "tableId";
      firstTable: string;
      secondTable: string;
    };
    "booking.table_required": Record<string, never>;
    "booking.table_off_layout": { field: "tableId"; layoutName: string; tableName: string };
    /** A table a person chose is in a zone that is closed when the booking arrives. */
    "booking.zone_closed": { field: "tableId"; closedZoneName: string };
    /** A table cannot be removed while a booking from the venue's today on is booked at it; `date`
     *  (`YYYY-MM-DD`) and `time` (`HH:MM`) are the earliest such booking's. */
    "table.booked": { tableId: string; date?: string; time?: string; moveBookingId?: string };
    "booking_profile.not_found": { profileId: string };
    "booking_profile.name_taken": { name: string };
    /** As `PaintedWhere`; `dates` are `YYYY-MM-DD`. */
    "booking_profile.painted": {
      name: string;
      seasons: string[];
      specialDays: string[];
      dates: string[];
    };
    /** `field` is the profile's field, or `body`. */
    "booking_profile.invalid": { field: string };
  }
}
