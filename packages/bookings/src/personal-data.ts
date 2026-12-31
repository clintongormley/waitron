import { jsonFile, type ModulePersonalData } from "@waitron/module";
import { asc, eq } from "drizzle-orm";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

const CREATED = "bookings-created.json";
const ANSWERED = "booking-requests-answered.json";
const PAYMENTS = "booking-payments-recorded.json";

export const BOOKINGS_PERSONAL_DATA: ModulePersonalData = {
  files: [CREATED, ANSWERED, PAYMENTS],

  async prepare(tx, { personId }) {
    const created = await tx
      .select({ bookingId: bookings.id, at: bookings.createdAt })
      .from(bookings)
      .where(eq(bookings.createdBy, personId))
      .orderBy(asc(bookings.createdAt), asc(bookings.id));
    const answered = await tx
      .select({ bookingId: bookings.id })
      .from(bookings)
      .where(eq(bookings.answeredBy, personId))
      .orderBy(asc(bookings.createdAt), asc(bookings.id));
    const recorded = await tx
      .select({
        bookingPaymentId: bookingAdvances.id,
        bookingId: bookingAdvances.bookingId,
        at: bookingAdvances.createdAt,
      })
      .from(bookingAdvances)
      .where(eq(bookingAdvances.recordedBy, personId))
      .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
    return async () => [
      ...(created.length === 0 ? [] : [jsonFile(CREATED, { entries: created })]),
      ...(answered.length === 0 ? [] : [jsonFile(ANSWERED, { entries: answered })]),
      ...(recorded.length === 0 ? [] : [jsonFile(PAYMENTS, { entries: recorded })]),
    ];
  },
};
