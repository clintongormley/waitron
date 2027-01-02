import type { Booking } from "./client.js";
import { guestsText, t, tf } from "./strings.js";

const NOT_COUNTED = ["requested", "cancelled", "declined", "withdrawn", "missed"];

export function bookingDayGroups(ordered: Booking[], multiple: boolean) {
  const groups = new Map<
    string,
    { title: string; sitting: boolean; other: boolean; rows: Booking[] }
  >();
  for (const b of ordered) {
    const period = b.diary?.period ?? null;
    const sitting = b.diary?.sitting ?? null;
    const key = JSON.stringify([b.departmentId, period, b.diary?.periodStart, sitting]);
    const title =
      (multiple ? `${b.diary!.department} · ` : "") +
      (sitting ?? period ?? t("booking.other_times"));
    const group = groups.get(key) ?? {
      title,
      sitting: sitting !== null,
      other: (sitting ?? period) === null,
      rows: [] as Booking[],
    };
    group.rows.push(b);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => Number(a.other) - Number(b.other))
    .map(([key, { title, sitting, rows }]) => {
      return { key, title, sitting, rows, counts: bookingCounts(rows) };
    });
}

export function bookingCounts(rows: Booking[], empty?: string) {
  const counted = rows.filter((b) => !NOT_COUNTED.includes(b.status));
  if (!counted.length && empty) return empty;
  const count =
    counted.length === 1
      ? t("booking.count_one")
      : tf("booking.count_many", { count: String(counted.length) });
  const guests = guestsText({ partySize: counted.reduce((sum, b) => sum + b.partySize, 0) });
  return `${count}, ${guests}`;
}
