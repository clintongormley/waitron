import { leftToBrowser } from "@waitron/ui";
import { bookingDayHref } from "./bookings-address.js";
import { html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatRelativeDay, formatUpcomingDay } from "@waitron/shared";
import { requestCard } from "@waitron/ui/src/request-card.js";
import "@waitron/ui/src/components/wt-relative-time.js";
import { allergyText, bookingEmailLine, bookingPlaces } from "./booking-row.js";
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
    return [
      {
        request: { ...row, ...booking },
        counts: bookingCounts(peers, t("booking.count_none")),
        places: bookingPlaces(booking, day, true),
      },
    ];
  });
}

export type RequestCards = Awaited<ReturnType<typeof requestCards>>;
type GuestRequest = RequestCards[number]["request"];

export function requestList(
  cards: RequestCards,
  openDay: (date: string) => void,
  accept: (b: GuestRequest) => void,
  decline: (b: GuestRequest) => void,
  busy: { id: string; action: "accept" | "decline" } | null,
  phone: boolean,
  refusal: unknown,
) {
  if (!cards.length) return refusal;
  return html`<section class=${phone ? "waiting phone" : "waiting"}>
    <h2>${t("booking.request_waiting")}</h2>
    ${refusal}
    <ul class="pairing-requests">
      ${repeat(
        cards,
        (c) => c.request.id,
        ({ request: b, counts, places }) => {
          const { timeZone, sitting, period } = b.diary!;
          const day = formatUpcomingDay(b.businessDay, currentLocale(), { timeZone });
          let when = day;
          if (sitting) when += " " + sitting;
          else if (period) {
            const today = day === formatRelativeDay(0, currentLocale());
            when = tf(today ? "booking.request_today" : "booking.request_period", { period, day });
          }
          const accepting = busy?.id === b.id && busy.action === "accept";
          return requestCard({
            rowTestId: "request-" + b.id,
            name: b.contactName,
            nameTestId: "request-name",
            details: html`<div class="arrival">
                ${formatUpcomingDay(b.bookingDate, currentLocale(), { timeZone })}
                ${b.bookingTime.slice(0, 5)} · ${guestsText(b)}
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
                ${typeof places === "string" ? tf(b.tables.length === 1 ? "booking.request_held_one" : "booking.request_held", { tables: places }) : places}
              </div>
              <span part="booking-allergies">${allergyText(b)}</span>
              ${b.notes ? html`<div>${tf("booking.request_note", { note: b.notes })}</div>` : nothing}
              ${bookingEmailLine(b)}
              <div class="request-links">
                <a
                  href=${bookingDayHref(b.businessDay)}
                  data-test="request-day"
                  @click=${(event: MouseEvent) => {
                    if (leftToBrowser(event)) return;
                    event.preventDefault();
                    openDay(b.businessDay);
                  }}
                >
                  ${when}: ${counts}
                </a>
                ${b.contactPhone ? html`<a href=${"tel:" + b.contactPhone}>${b.contactPhone}</a>` : nothing}
              </div>`,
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
                ?disabled=${busy !== null && !accepting}
                ?loading=${accepting}
                @click=${() => accept(b)}
                >${t("booking.request_accept")}</wt-button
              >`,
          });
        },
      )}
    </ul>
  </section>`;
}
