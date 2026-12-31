import { currentLocale } from "@waitron/dashboard-kit";
import {
  allergenName,
  bookingTableNames,
  formatBusinessDate,
  formatClockTime,
  formatTimeRange,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-lozenge.js";
import { html, nothing } from "lit";
import { overlap } from "../arrange/room-clash.js";
import { hasAssignedTable, isComing, keepsTables } from "./booking-tables-field.js";
import { t, tf } from "./strings.js";
import type { Booking } from "./client.js";

export function bookingTimeText(b: Booking, wide = false) {
  const start = b.bookingTime.slice(0, 5);
  const time =
    b.untilAt && b.diary && !b.openEnded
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

export function isLate(b: Booking): boolean {
  return b.status === "booked" && !!b.lateAt && Date.parse(b.lateAt) <= Date.now();
}

export function bookingName(b: Booking) {
  const sitting = b.diary?.sitting;
  const start =
    sitting && !b.bookingTime.startsWith(sitting)
      ? html`<strong>${bookingTimeText({ ...b, openEnded: true })}</strong> `
      : nothing;
  return html`${start}<strong data-test="row-name">${b.contactName}</strong
    >${isLate(b) ? html` <span part="booking-late">${t("booking.late")}</span>` : nothing}`;
}

export function allergyText({ allergens }: Booking): string {
  return allergens?.length
    ? tf("booking.allergic_to", {
        allergens: allergens.map((code) => allergenName(code, currentLocale())).join(", "),
      })
    : "";
}

export function bookedBy({ source }: Booking): string {
  return t(source === "online" ? "booking.by_online" : "booking.staff");
}

function stay(b: Booking) {
  return { from: Date.parse(b.arrivesAt!), until: Date.parse(b.untilAt!) };
}

function warning(text: string) {
  return html`<wt-lozenge tone="warning" wrap>${text}</wt-lozenge>`;
}

export function bookingEmailLine(b: Booking) {
  return b.emailFailed
    ? html`<span part="booking-email">${warning(t("booking.email_failed"))}</span>`
    : nothing;
}

export function bookingPlaces(b: Booking, day: Booking[], hasTables: boolean, phone = false) {
  const dot = phone ? "· " : "";
  if (hasTables && isComing(b) && !hasAssignedTable(b))
    return html`${dot}${warning(t("booking.table_none"))}`;
  const names = bookingTableNames(b.tables);
  if (!names) return nothing;
  if (!keepsTables(b)) return names;
  const clashes = b.tables.filter(
    (table) =>
      table.id &&
      day.some(
        (other) =>
          other !== b &&
          keepsTables(other) &&
          overlap(stay(b), stay(other)) &&
          other.tables.some((t) => t.id === table.id),
      ),
  );
  if (!clashes.length) return names;
  const plain = bookingTableNames(b.tables.filter((table) => !clashes.includes(table)));
  return html`${plain ? html`${dot}${plain} ` : nothing}<span part="booking-clashes"
      >${clashes.map((table) => warning(tf("booking.double", { table: table.name })))}</span
    >`;
}
