import { encodePathSegment, type UrlPathConfig } from "@waitron/ui";

export const bookingsPath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { bookings: { view: "view", date: "date", booking: "booking" } },
};

export function bookingDayHref(date: string) {
  return `/bookings/date/${encodePathSegment(date)}`;
}

export function bookingHref(date: string, id: string): string {
  return `${bookingDayHref(date)}/booking/${encodePathSegment(id)}`;
}
