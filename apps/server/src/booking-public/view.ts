import type { BookingPlace as Place, BookingTime as Time, GuestBooking } from "@waitron/module";

export const publicZone = ({ id, name }: Place["zones"][number]) => ({ id, name });

export function publicPlace(place: Place) {
  const {
    venue: { name, address, phone, timeZone },
    languages,
    departments,
    otherOffers,
    state,
    message,
    privacyNoticeUrl,
    zones,
    largestParty,
    lateMinutes,
    today,
    furthest,
    next,
  } = place;
  return {
    venue: { name, address, phone, timeZone },
    languages,
    departments: departments.map(({ name, address, today, nextForTwo }) => ({
      name,
      address,
      today,
      nextForTwo: nextForTwo && { date: nextForTwo.date, time: nextForTwo.time },
    })),
    otherOffers,
    state,
    message,
    privacyNoticeUrl,
    zones: zones.map(publicZone),
    largestParty,
    lateMinutes,
    today,
    furthest,
    next: next && { at: next.at, from: next.from, to: next.to },
  };
}

export function publicTime({
  businessDay,
  date,
  time,
  zoneIds,
  until,
  open_ended,
  asks,
  asksLimit,
  sitting,
  part,
  period,
}: Time) {
  return {
    businessDay,
    date,
    time,
    zoneIds,
    until,
    open_ended,
    asks,
    asksLimit,
    sitting,
    part,
    period,
  };
}

export const publicBooking = (read: GuestBooking, venue: Place["venue"]) => ({
  status: read.status,
  name: read.name,
  party: read.party,
  zone: read.zone && publicZone(read.zone),
  businessDay: read.businessDay,
  date: read.date,
  time: read.time,
  until: read.until,
  open_ended: read.open_ended,
  part: read.part,
  arrivesAt: read.arrivesAt,
  untilAt: read.untilAt,
  changeUntil: read.changeUntil,
  canCancel: read.canCancel,
  hasPayment: read.hasPayment,
  lateMinutes: read.lateMinutes,
  address: read.address,
  department: read.department,
  venue,
});
