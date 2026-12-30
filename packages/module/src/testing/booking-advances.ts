import type { BookingAdvanceServices } from "../booking-seats.js";

/** For a suite that never records a booking's payment: the description is empty and no refund is live. */
export function unusedBookingAdvances(): BookingAdvanceServices {
  const unused = () => Promise.reject(new Error("unused booking payments"));
  return {
    checkBookingRefunds: unused,
    refundCard: unused,
    withIssuance: () => unused(),
    readBookingPaymentDelivery: unused,
    issueBookingAdvance: unused,
    describeAdvances: async () => [],
    creditBookingAdvances: unused,
    refuseLiveBookingRefund: async () => {},
    refuseWaitingAdvances: unused,
    giveBackBookingAdvance: unused,
    emailBookingAdvance: unused,
  };
}
