import { formatBusinessDate } from "@waitron/shared";
import { bookingSummary, fillTemplate } from "@waitron/ui-core/email";
import { saveFile } from "@waitron/ui/src/save-file.js";
import { html, nothing } from "lit";
import { bookingCalendar } from "./booking-calendar.js";
import { callRestaurant } from "../call-restaurant.js";

export type Confirmation = {
  key: string;
  booking: {
    status: "requested" | "booked";
    businessDay: string;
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
  eventId: string,
  locale: string,
) {
  const request = b.status === "requested";
  const { row, rows, location, deadline, hold } = bookingRows(b, language, t);
  const { phone } = b.venue;
  const download = () =>
    saveFile(
      new Blob([bookingCalendar(b, eventId)], { type: "text/calendar;charset=utf-8" }),
      "booking.ics",
    );
  const link = "/_book/b/" + encodeURIComponent(key) + "?lang=" + encodeURIComponent(locale);
  return html`<h2 tabindex="-1">${request ? t.requestSent : t.tableBooked}</h2>
    ${rows()}
    ${!request && allergies.length ? row(t.allergicTo, allergies.map((c) => t[c]).join(", ")) : nothing}
    ${
      request
        ? html`<p class="book-message">${t.waitStaff}</p>`
        : html`<p class="book-message">${fillTemplate(t.bookConfirmation!, { email })} ${hold}</p>
            <p class=${deadline ? "book-deadline" : "book-message"}>${deadline || t.bookLocked}</p>`
    }
    ${location} ${callRestaurant(phone, t.callRestaurant!, "link")}
    <footer>
      <wt-foot-button-bar>
        ${
          request
            ? nothing
            : html`<wt-button variant="secondary" @click=${download}>${t.bookCalendar}</wt-button>
                ${b.changeUntil ? html`<wt-button icon="pencil" variant="secondary" href=${link + "#change"}>${t.changeBooking}</wt-button>` : nothing}`
        }
        ${b.canCancel ? html`<wt-button variant="secondary" href=${link + "#cancel"}>${request ? t.withdrawBooking : t.cancelBooking}</wt-button>` : nothing}
      </wt-foot-button-bar>
    </footer>`;
}

export function bookingRows(
  b: Omit<Confirmation["booking"], "status">,
  language: string,
  t: Record<string, string>,
) {
  const { address, timeZone } = b.venue;
  const { when, deadline, hold, declined, missed } = bookingSummary(
    language,
    timeZone,
    {
      businessDay: b.businessDay,
      arrival: b.arrivesAt,
      holdMinutes: b.lateMinutes,
      ...(b.untilAt && { until: b.untilAt }),
      ...(b.changeUntil && { changeUntil: b.changeUntil }),
    },
    formatBusinessDate,
  );
  const row = (label: string | undefined, value: string | number) =>
    html`<div class="book-row"><span>${label}</span><strong>${value}</strong></div>`;
  const rows = () =>
    html` <style>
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
        .book-row span,
        .book-address a {
          flex-shrink: 0;
        }
        .booking .book-address {
          display: flex;
          align-items: center;
          gap: var(--wt-space-2);
          color: var(--wt-color-text-muted);
        }
        .book-address a {
          margin-inline-start: auto;
          justify-content: flex-end;
          display: flex;
          align-items: center;
          min-block-size: var(--wt-tap-min);
          min-inline-size: var(--wt-tap-min);
          color: var(--wt-color-primary-text);
        }
      </style>
      ${row(t.bookWhen, when)} ${row(t.bookGuests, b.party)}
      ${b.zone ? row(t.bookArea, b.zone.name) : nothing} ${row(t.collectionName, b.name)}`;
  const location = html`${address ? html`<div class="book-address"><wt-icon name="map-pin" aria-hidden="true"></wt-icon>${address}<a href=${"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)} rel="noreferrer" target="_blank">${t.map}</a></div>` : nothing}`;
  return { row, rows, location, deadline, hold, declined, missed };
}
