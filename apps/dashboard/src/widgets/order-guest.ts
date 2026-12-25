import { formatAbsoluteDate } from "@waitron/shared";
import { detailRow } from "@waitron/ui";
import { html, nothing } from "lit";
import type { OrderDetailDto, OrderGuestDto } from "../api/orders-api.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";

type Booking = NonNullable<OrderGuestDto["booking"]>;

/** Where the bill was opened, and its label, for the line under the window's title. */
export function orderPlace({ row, guest }: OrderDetailDto, bill: string): string[] {
  if (!row.counter) return [row.tables.join(", "), bill];
  return guest.collection && !guest.collection.takenOver && row.orderNumber !== null
    ? [fill("orders.detail.online_order", { number: String(row.orderNumber) })]
    : [t("orders.counter"), bill];
}

const BOOKING_ENDED: Partial<Record<Booking["status"], StringKey>> = {
  cancelled: "orders.detail.booking_cancelled",
  no_show: "orders.detail.booking_no_show",
};

function bookingFacts(booking: Booking) {
  const ended = BOOKING_ENDED[booking.status];
  return html`<section>
    <h3>${t("orders.detail.booking")}</h3>
    <dl class="details">
      ${detailRow(t("person.name"), booking.contactName)}
      ${booking.contactPhone ? detailRow(t("receipts.phone"), booking.contactPhone) : nothing}
      ${detailRow(t("menu_publications.date_label"), formatAbsoluteDate(booking.bookingDate, currentLocale()))}
      ${detailRow(t("menu_publications.time_label"), booking.bookingTime.slice(0, 5))}
      ${detailRow(t("orders.detail.party_size"), booking.partySize)}
      ${ended ? detailRow(t("orders.status"), t(ended)) : nothing}
    </dl>
  </section>`;
}

/** Who booked and who collects the order, each under its own heading. */
export function guestFacts(guest: OrderGuestDto, date: (at: string) => string) {
  const { booking, moreBookings = [], collection } = guest;
  return html`${booking ? [booking, ...moreBookings].map(bookingFacts) : nothing}${
    collection
      ? html`<section>
          <h3>${t("collection.title")}</h3>
          <dl class="details">
            ${detailRow(t("person.name"), collection.name)}
            ${detailRow(t("orders.detail.guest_email"), collection.email)}
            ${detailRow(t("menu_publications.time_label"), date(collection.wantedAt))}
          </dl>
        </section>`
      : nothing
  }`;
}
