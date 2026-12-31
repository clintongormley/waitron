import { calendarViewPath } from "@waitron/venue-service/dashboard/opening-hours-paths";
import { encodePathSegment } from "@waitron/ui";

export function bookingTabPath(departmentId: string) {
  return `/venue-operations/department/${encodePathSegment(departmentId)}/view/online-booking`;
}

export function bookingProfilePath(departmentId: string, profileId?: string) {
  const tab = bookingTabPath(departmentId);
  return profileId === undefined ? `${tab}/new` : `${tab}/profile/${encodePathSegment(profileId)}`;
}

export function bookingPaintPath(department: string, season?: string) {
  const view = calendarViewPath("online", season ? { season, department } : { department });
  return view + "?back=" + encodeURIComponent(bookingTabPath(department));
}
