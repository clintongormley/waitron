import { html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { bookingTableNames, formatUpcomingDay } from "@waitron/shared";
import { requestCard } from "@waitron/ui/src/request-card.js";
import "@waitron/ui/src/components/wt-relative-time.js";
import { allergyText, bookingEmailLine } from "./booking-row.js";
import { guestsText, t, tf } from "./strings.js";

import { bookingCounts } from "./booking-day-groups.js";
import type { BookingApi } from "./client.js";

export async function requestCards(api: BookingApi) {
  const waiting = await api.listRequests();
  const dates = [...new Set(waiting.map((row) => row.businessDay))];
  const days = new Map(
    await Promise.all(dates.map(async (date) => [date, await api.listBookings(date)] as const)),
  );
  return waiting.flatMap((row) => {
    const day = days.get(row.businessDay)!;
    const booking = day.find((b) => b.id === row.id && b.status === "requested");
    if (!booking) return [];
    const { period, periodStart, sitting } = booking.diary!;
    const peers =
      period === null && sitting === null
        ? day
        : day.filter(
            (b) =>
              b.departmentId === booking.departmentId &&
              b.diary?.periodStart === periodStart &&
              (sitting === null || b.diary?.sitting === sitting),
          );
    return [{ request: { ...row, ...booking }, counts: bookingCounts(peers) }];
  });
}

export type RequestCards = Awaited<ReturnType<typeof requestCards>>;
type GuestRequest = RequestCards[number]["request"];

export function requestList(
  cards: RequestCards,
  openDay: (date: string) => void,
  accept: (b: GuestRequest) => void,
  decline: (b: GuestRequest) => void,
  busy: boolean,
  phone: boolean,
) {
  if (!cards.length) return nothing;
  return html`<section class=${phone ? "waiting phone" : "waiting"}>
    <h2>${t("booking.request_waiting")}</h2>
    <ul class="pairing-requests">
      ${repeat(
        cards,
        (c) => c.request.id,
        ({ request: b, counts }) => {
          const { timeZone, sitting, period } = b.diary!;
          const day = formatUpcomingDay(b.bookingDate, currentLocale(), { timeZone });
          const when = sitting
            ? day + " " + sitting
            : period
              ? tf("booking.request_period", { period, day })
              : day;
          const tables = bookingTableNames(b.tables);
          return requestCard({
            rowTestId: "request-" + b.id,
            name: b.contactName,
            nameTestId: "request-name",
            details: html`<div class="arrival">
                ${day} ${b.bookingTime.slice(0, 5)} · ${guestsText(b)}
              </div>
              <div>
                ${t("booking.request_asked")}<wt-relative-time
                  datetime=${b.createdAt}
                  locale=${currentLocale()}
                  time-zone=${timeZone}
                ></wt-relative-time>
                · ${t(`booking.request_${b.asks}`)}
              </div>
              <div>
                ${tables ? tf("booking.request_held", { tables }) : t("booking.table_none")}
              </div>
              <span part="booking-allergies">${allergyText(b)}</span>
              ${b.notes ? html`<div>“${b.notes}”</div>` : nothing} ${bookingEmailLine(b)}
              <button type="button" data-test="request-day" @click=${() => openDay(b.businessDay)}>
                ${when}: ${counts}
              </button>
              ${b.contactPhone ? html`<a href=${"tel:" + b.contactPhone}>${b.contactPhone}</a>` : nothing}`,
            actions: html`<wt-button
                variant="secondary"
                data-test="request-decline"
                aria-label=${t("booking.request_decline") + " " + b.contactName}
                ?disabled=${busy}
                @click=${() => decline(b)}
                >${t("booking.request_decline")}</wt-button
              ><wt-button
                variant="secondary"
                data-test="request-accept"
                aria-label=${t("booking.request_accept") + " " + b.contactName}
                ?disabled=${busy}
                @click=${() => accept(b)}
                >${t("booking.request_accept")}</wt-button
              >`,
          });
        },
      )}
    </ul>
  </section>`;
}
