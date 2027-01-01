import type { BookingRoom } from "@waitron/module";

export function unusedBookingRoom(): BookingRoom {
  const unused = () => Promise.reject(new Error("unused booking room"));
  return { arrival: async () => null, closedZones: async () => [], read: unused, day: unused };
}
