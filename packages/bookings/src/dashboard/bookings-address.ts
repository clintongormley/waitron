import { encodePathSegment, type UrlPathConfig } from "@waitron/ui";

export const bookingsPath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { bookings: { view: "view", date: "date", booking: "booking" } },
};

export function bookingHref(date: string, id: string): string {
  return `/bookings/date/${encodePathSegment(date)}/booking/${encodePathSegment(id)}`;
}
