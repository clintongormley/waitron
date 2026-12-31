import { readSettings, readVenueClock } from "@waitron/db";
import type { BookingGuests, BookingTime } from "@waitron/module";
import { resolveEnabledContentText, businessDayAt } from "@waitron/shared";
import { rangeDates, listDepartments } from "@waitron/venue-service";
import { resolveBookingPaint } from "./paint.js";
import { listProfiles } from "./profiles.js";
import { zoneLimits } from "./size-check.js";
import { zoneCapacities } from "./most-guests.js";
import { openDates } from "./opens.js";
import { nextForTwo, offerDay, offerDays } from "./read-offer.js";
import { ONLINE_BOOKING_SETTINGS } from "./settings.js";

export const bookingGuests: BookingGuests = async (tx, room, now, ask, content) => {
  const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  const known = (await listDepartments(tx)).filter(({ id }) => doc[id]?.address);
  const enabled = known.filter(({ id }) => doc[id]!.enabled);
  const selected = ask.address
    ? known.find(({ id }) => doc[id]!.address === ask.address)
    : (enabled[0] ?? known[0]);
  if (!selected) return null;
  if (ask.key) return "pass.invalid";
  const departmentId = selected.id;
  const settings = doc[departmentId]!;
  const guest = { departmentId, party: ask.party!, zoneId: ask.zone ?? null };
  if (ask.kind === "days")
    return Object.fromEntries(await offerDays(tx, room, guest, ask.from!, ask.to!, now));
  if (ask.kind === "times") {
    const day = ask.day!;
    const offers = await offerDay(tx, room, guest, day, now);
    if (!offers.length) return [];
    const { periods } = await room.day(tx, { departmentId, businessDay: day });
    const times: BookingTime[] = [];
    for (const offer of offers) {
      const { date, time, until } = offer;
      const at = (await room.arrival(tx, { date, time }))!.instant;
      const period = periods.find((p) => p.startsAt <= at && at < p.endsAt);
      times.push({
        ...offer,
        period: period!.name,
        open_ended: until === null,
        part: date > day || time >= "18:00" ? "evening" : "afternoon",
      });
    }
    return times;
  }
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, now);
  const dates = openDates(settings.opens, now, clock);
  const departments = [];
  for (const { id, name } of enabled.includes(selected) ? enabled : [selected, ...enabled]) {
    departments.push({
      name,
      address: doc[id]!.address!,
      today,
      nextForTwo: doc[id]!.enabled
        ? await nextForTwo(tx, room, id, today, openDates(doc[id]!.opens, now, clock).furthest, now)
        : null,
    });
  }
  const paint = await resolveBookingPaint(tx, departmentId, rangeDates(today, dates.furthest));
  const used = new Set(
    [...paint.values()].flatMap((blocks) => blocks.map((block) => block.profileId)),
  );
  const profiles = (await listProfiles(tx, departmentId)).filter((p) => used.has(p.id));
  const capacities = await zoneCapacities(tx, departmentId);
  let largestParty = 0;
  const { zones } = await room.day(tx, { departmentId, businessDay: today });
  const allowed = zones.filter(({ id }) => {
    for (let party = capacities.get(id) ?? 0; party > 0; party--) {
      if (profiles.some((profile) => zoneLimits(profile, party)?.has(id) ?? true)) {
        largestParty = Math.max(largestParty, party);
        return true;
      }
    }
    return false;
  });
  return {
    departmentId,
    departments,
    state: settings.enabled ? "on" : "off",
    message: resolveEnabledContentText(
      settings.message,
      ask.language ?? content.defaultLanguage,
      content,
    ),
    zones: allowed,
    largestParty,
    lateMinutes: settings.lateMinutes,
    today,
    furthest: dates.furthest,
    next: { ...dates.next, at: dates.next.at.toISOString() },
  };
};
