import { html, nothing } from "lit";
import { formatAbsoluteTime, formatClockTime, type guestMenuWords } from "@waitron/shared";
import type { CustomerMenuPage } from "./customer-menu-page.js";

export type CollectionAvailability = {
  timeZone: string;
  ordering: { opensAt?: string | null; state: string };
  now?: { readyAt: string } | null;
};

export function orderPlace(page: CustomerMenuPage, words: ReturnType<typeof guestMenuWords>) {
  const closed = page.orderState === "closed";
  const collection = page.collection;
  const ready = page.collectionAt === null ? collection?.now?.readyAt : page.collectionAt;
  const timing = closed
    ? collection?.ordering.opensAt &&
      words.text.collectionOpens!.replace(
        "{time}",
        formatAbsoluteTime(collection.ordering.opensAt, words.language, {
          timeZone: collection.timeZone,
        }),
      )
    : collection &&
      ready &&
      (page.collectionAt === null ? words.text.collectNow! : words.text.collectAt!).replace(
        "{time}",
        formatClockTime(ready, collection.timeZone, words.language),
      );
  return html`<div class="place" role="status" ?data-closed=${closed}>
    <wt-icon name="menu-map" size="lg" aria-hidden="true"></wt-icon>
    <div>
      <strong>${closed ? words.text.ordersClosed : page.place}</strong
      >${timing ? html`<div>${timing}</div>` : nothing}${!closed && page.area ? html`<div>${page.area}</div>` : nothing}
    </div>
  </div>`;
}
