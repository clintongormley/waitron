import type { BookingPlace as Place, BookingTime as Time } from "@waitron/module";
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
    zones: zones.map(({ id, name }) => ({ id, name })),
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
