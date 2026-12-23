import { styleMap } from "lit/directives/style-map.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { html, nothing } from "lit";
import { formatAbsoluteTime, formatClockTime, type guestMenuWords } from "@waitron/shared";
import type { CustomerMenuPage } from "./customer-menu-page.js";

export type CollectionAvailability = {
  timeZone: string;
  ordering: { opensAt?: string | null; state: string };
  now?: { readyAt: string; menuVersionId: string } | null;
  times: { at: string; menuVersionId: string }[];
  menus: { menuVersionId: string; names: Record<string, string> }[];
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
    : collection && page.collectionAt === undefined
      ? words.text.collectionTimeUnavailable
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
    ${
      collection && !closed
        ? html`<wt-button
            variant="ghost"
            @click=${() => {
              page.choosingTime = true;
            }}
            >${words.text.chooseTime}</wt-button
          >`
        : nothing
    }
  </div>`;
}

export function collectionSheet(page: CustomerMenuPage, words: ReturnType<typeof guestMenuWords>) {
  const collection = page.collection;
  if (!collection || !page.choosingTime || page.orderState === "closed") return nothing;
  const tile = (at: string | null, label: string) =>
    html`<wt-choice-tile
      centered
      .label=${label}
      .selected=${page.collectionAt === at}
      @click=${() => {
        page.choosingTime = false;
        page.chooseTime?.(at);
      }}
    ></wt-choice-tile>`;
  return html`<wt-step-sheet
    open
    modal
    focus-sheet
    .heading=${words.text.chooseTime}
    .closeLabel=${words.text.closeFilters}
    @wt-step-sheet-dismiss=${() => {
      page.choosingTime = false;
    }}
  >
    ${collection.now ? tile(null, words.text.collectNow!.replace("{time}", formatClockTime(collection.now.readyAt, collection.timeZone, words.language))) : nothing}
    ${collection.menus.map(({ menuVersionId, names }) => {
      const times = collection.times.filter((time) => time.menuVersionId === menuVersionId);
      return times.length
        ? html`<h3>
              ${names[page.menu!.language] ?? names[page.defaultLanguage] ?? Object.values(names)[0]}
            </h3>
            <div class="collection-times">
              ${times.map(({ at }) => tile(at, formatClockTime(at, collection.timeZone, words.language)))}
            </div>`
        : nothing;
    })}
  </wt-step-sheet>`;
}

export function statusPage(page: CustomerMenuPage) {
  return html`<article
    data-theme=${page.appearance?.scheme ?? "light"}
    style=${styleMap(page.appearance?.tokens ?? {})}
  >
    <header class="title-row">
      <h1 class="menu-title">${page.menu!.name}</h1>
      <slot name="header-actions"></slot>
    </header>
    <slot></slot>
  </article>`;
}
