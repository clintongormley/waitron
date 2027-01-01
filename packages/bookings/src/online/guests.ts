import { readVenueClock } from "@waitron/db";
import type { BookingGuests } from "@waitron/module";
import { resolveEnabledContentText, businessDayAt } from "@waitron/shared";
import { rangeDates } from "@waitron/venue-service";
import { resolveBookingPaint } from "./paint.js";
import { listProfiles } from "./profiles.js";
import { zoneLimits } from "./size-check.js";
import { zoneCapacities } from "./most-guests.js";
import { openDates } from "./opens.js";
import { nextForTwo, offerDay, offerDays } from "./read-offer.js";
import { pausedDay } from "./pause.js";
import { readAddressed } from "./settings.js";
import { timeRows } from "./time-rows.js";

export const bookingGuests: BookingGuests = async (tx, room, now, ask, content) => {
  const { doc, known } = await readAddressed(tx);
  const enabled = known.filter(({ id }) => doc[id]!.enabled);
  const selected = ask.address
    ? known.find(({ id }) => doc[id]!.address === ask.address)
    : (enabled[0] ?? known[0]);
  if (!selected) return null;
  const departmentId = selected.id;
  const settings = doc[departmentId]!;
  const { changing } = ask;
  const guest = { departmentId, party: ask.party!, zoneId: ask.zone ?? null, changing };
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, now);
  if (ask.kind === "days") {
    const from = ask.from!,
      to = ask.to!;
    const days = from < today ? rangeDates(from, to).filter((day) => day < today) : [];
    const offered =
      to < today ? [] : await offerDays(tx, room, guest, from < today ? today : from, to, now);
    return Object.fromEntries([...days.map((day) => [day, "closed"] as const), ...offered]);
  }
  if (ask.kind === "times") {
    const day = ask.day!;
    if (day < today) return [];
    const offers = await offerDay(tx, room, guest, day, now);
    return timeRows(tx, room, departmentId, day, offers);
  }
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
      if (
        profiles.some((profile) => {
          const { arrivals } = profile;
          if (
            arrivals.kind === "any" &&
            arrivals.guestsPerTime !== null &&
            party > arrivals.guestsPerTime
          )
            return false;
          return zoneLimits(profile, party)?.has(id) ?? true;
        })
      ) {
        largestParty = Math.max(largestParty, party);
        return true;
      }
    }
    return false;
  });
  const open = (await pausedDay(tx, departmentId, today)) ? "paused" : "on";
  return {
    departmentId,
    departments,
    state: settings.enabled ? open : "off",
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
