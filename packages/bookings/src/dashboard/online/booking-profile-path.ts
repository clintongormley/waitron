import { encodePathSegment } from "@waitron/ui";

export function bookingTabPath(departmentId: string) {
  return `/venue-operations/department/${encodePathSegment(departmentId)}/view/online-booking`;
}

export function bookingProfilePath(departmentId: string, profileId?: string) {
  const tab = bookingTabPath(departmentId);
  return profileId === undefined ? `${tab}/new` : `${tab}/profile/${encodePathSegment(profileId)}`;
}
