import { encodePathSegment } from "@waitron/ui";

export function bookingProfilePath(departmentId: string, profileId?: string) {
  const tab = `/venue-operations/department/${encodePathSegment(departmentId)}/view/online-booking`;
  return profileId === undefined ? `${tab}/new` : `${tab}/profile/${encodePathSegment(profileId)}`;
}
