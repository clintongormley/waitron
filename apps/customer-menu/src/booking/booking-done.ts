import { calendarDateKey, formatBusinessDate, formatClockTime } from "@waitron/shared";
import { html, nothing } from "lit";
import { bookingCalendar } from "./booking-calendar.js";
import { callRestaurant } from "../call-restaurant.js";

export type Confirmation = {
  key: string;
  booking: {
    status: "requested" | "booked";
    date: string;
    time: string;
    until: string | null;
    party: number;
    name: string;
    zone: { name: string } | null;
    venue: { name: string; address: string; phone: string | null; timeZone: string };
    arrivesAt: string;
    untilAt: string | null;
    lateMinutes: number;
    changeUntil: string | null;
    canCancel: boolean;
  };
};

export function done(
  { key, booking: b }: Confirmation,
  language: string,
  t: Record<string, string>,
  email: string,
  allergies: string[],
) {
  const request = b.status === "requested";
  const { address, phone, timeZone } = b.venue;
  const row = (label: string | undefined, value: string | number) =>
    html`<div class="book-row"><span>${label}</span><strong>${value}</strong></div>`;
  const link = "/_book/b/" + encodeURIComponent(key);
  return html` <style>
      .book-row {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-3);
        border-bottom: 1px solid var(--wt-color-border);
        padding-block: var(--wt-space-3);
        overflow-wrap: anywhere;
      }
      .book-row strong {
        text-align: end;
      }
      .booking a {
        color: var(--wt-color-primary-text);
      }
      .booking p {
        margin-block: var(--wt-space-3);
      }
      .booking .book-actions {
        margin-inline: 0;
        grid-template-columns: minmax(0, 1fr);
        --wt-action-text: var(--wt-color-primary-text);
        --wt-action-border-color: var(--wt-color-primary-text);
        display: grid;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-3);
      }
      .book-actions a {
        border: 1px solid currentColor;
        border-radius: var(--wt-radius-md);
        display: grid;
        align-content: center;
        min-height: var(--wt-tap-min);
        text-decoration: none;
        font-weight: bold;
      }
    </style>
    <h2 tabindex="-1">${request ? t.requestSent : t.tableBooked}</h2>
    ${row(t.bookWhen, formatBusinessDate(b.date, language) + " " + b.time + (b.until ? "–" + b.until : ""))}
    ${row(t.bookGuests, b.party)} ${b.zone ? row(t.bookArea, b.zone.name) : nothing}
    ${row(t.collectionName, b.name)}
    ${!request && allergies.length ? row(t.allergicTo, allergies.map((c) => t[c]).join(", ")) : nothing}
    ${
      request
        ? html`<p>${t.waitStaff}</p>`
        : html`<p>
              ${t.bookConfirmation!.replace("{email}", email)}
              ${t.bookHold!.replace("{n}", String(b.lateMinutes))}
            </p>
            <p>
              ${b.changeUntil ? t.bookDeadline!.replace("{time}", formatClockTime(b.changeUntil, timeZone, language)).replace("{date}", formatBusinessDate(calendarDateKey(b.changeUntil, timeZone), language)) : t.bookLocked}
            </p>`
    }
    ${address ? html`<div class="book-row">${address}<a href=${"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)} rel="noreferrer" target="_blank">${t.map}</a></div>` : nothing}
    ${callRestaurant(phone, t.callRestaurant!, "secondary")}
    <footer class="book-actions">
      ${
        request
          ? nothing
          : html`<a
                download="booking.ics"
                href=${"data:text/calendar;charset=utf-8," + encodeURIComponent(bookingCalendar(b))}
                >${t.bookCalendar}</a
              >
              ${b.changeUntil ? html`<wt-button variant="secondary" href=${link + "#change"}>${t.changeBooking}</wt-button>` : nothing}`
      }
      ${b.canCancel ? html`<wt-button variant="secondary" href=${link + "#cancel"}>${request ? t.withdrawBooking : t.cancelBooking}</wt-button>` : nothing}
    </footer>`;
}
