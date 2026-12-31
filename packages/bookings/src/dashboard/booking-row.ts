import { currentLocale } from "@waitron/dashboard-kit";
import {
  bookingTableNames,
  formatBusinessDate,
  formatClockTime,
  formatTimeRange,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-lozenge.js";
import { html, nothing } from "lit";
import { t, tf } from "./strings.js";
import type { Booking } from "./client.js";

export function bookingTimeText(b: Booking, wide = false) {
  const start = b.bookingTime.slice(0, 5);
  const time =
    b.untilAt && b.diary
      ? formatTimeRange(start, formatClockTime(b.untilAt, b.diary.timeZone))
      : start;
  const date =
    b.businessDay && b.bookingDate !== b.businessDay
      ? `${formatBusinessDate(b.bookingDate, currentLocale())} `
      : "";
  return wide
    ? html`${date}<span part="booking-time"
          ><strong>${start}</strong>${time.slice(start.length)}</span
        >`
    : date + time;
}

function holds(b: Booking) {
  return b.status === "booked" || b.status === "seated";
}

function warning(text: string) {
  return html`<wt-lozenge tone="warning" wrap>${text}</wt-lozenge>`;
}

export function bookingPlaces(b: Booking, day: Booking[], hasTables: boolean, phone = false) {
  const names = bookingTableNames(b.tables);
  if (names === "") return nothing;
  if (!names)
    return hasTables && b.status === "booked" ? warning(t("booking.table_none")) : nothing;
  if (!holds(b)) return names;
  const clashes = b.tables.filter(
    (table) =>
      table.id &&
      day.some(
        (other) =>
          other !== b &&
          holds(other) &&
          other.arrivesAt! < b.untilAt! &&
          b.arrivesAt! < other.untilAt! &&
          other.tables.some((t) => t.id === table.id),
      ),
  );
  if (!clashes.length) return names;
  const plain = bookingTableNames(b.tables.filter((table) => !clashes.includes(table)));
  return html`${plain ? html`${phone ? "· " : ""}${plain} ` : nothing}<span part="booking-clashes"
      >${clashes.map((table) => warning(tf("booking.double", { table: table.name })))}</span
    >`;
}
