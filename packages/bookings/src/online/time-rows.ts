import type { Transaction } from "@waitron/db";
import type { BookingRoom, BookingTime } from "@waitron/module";
import type { OfferedTime } from "./offer.js";

export const partOf = (businessDay: string, date: string, time: string) =>
  date > businessDay || time >= "18:00" ? "evening" : "afternoon";

/** The offers of one business day as a guest's page shows them. */
export async function timeRows(
  tx: Transaction,
  room: BookingRoom,
  departmentId: string,
  businessDay: string,
  offers: readonly OfferedTime[],
): Promise<BookingTime[]> {
  if (!offers.length) return [];
  const { periods } = await room.day(tx, { departmentId, businessDay });
  const times: BookingTime[] = [];
  for (const offer of offers) {
    const { date, time, until } = offer;
    const at = (await room.arrival(tx, { date, time }))!.instant;
    const period = periods.find((p) => p.startsAt <= at && at < p.endsAt);
    times.push({
      ...offer,
      period: period!.name,
      open_ended: until === null,
      part: partOf(businessDay, date, time),
    });
  }
  return times;
}
