import type { BookingAdvanceServices } from "../booking-seats.js";

/** For a suite that never records a booking's payment: every verb but the description refuses. */
export function unusedBookingAdvances(): BookingAdvanceServices {
  const unused = () => Promise.reject(new Error("unused booking payments"));
  return {
    applySeatedAdvances: unused,
    withIssuance: () => unused(),
    readBookingPaymentDelivery: unused,
    issueBookingAdvance: unused,
    describeAdvances: async () => [],
    creditBookingAdvances: unused,
    refuseWaitingAdvances: unused,
    giveBackBookingAdvance: unused,
    emailBookingAdvance: unused,
  };
}
