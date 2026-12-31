export interface Place {
  venue: { name: string; phone: string | null; address: string | null; timeZone: string };
  languages: readonly string[];
  departments: readonly {
    name: string;
    address: string;
    today: string;
    nextForTwo: { date: string; time: string } | null;
  }[];
  otherOffers: boolean;
  state: "on" | "paused" | "off";
  message: string;
  privacyNoticeUrl?: string;
  zones: readonly { id: string; name: string }[];
  largestParty: number;
  lateMinutes: number;
  today: string;
  furthest: string;
  next: { at: string; from: string; to: string } | null;
}
export interface Time {
  businessDay: string;
  date: string;
  time: string;
  zoneIds: readonly string[];
  until: string | null;
  open_ended: boolean;
  asks: "partySize" | "notice" | "always" | null;
  asksLimit: number | null;
  sitting: boolean;
  part: "afternoon" | "evening";
  period: string;
}
export type Days = Readonly<Record<string, "open" | "full" | "closed" | "too_many">>;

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
