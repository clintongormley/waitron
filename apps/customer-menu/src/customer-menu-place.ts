import { orderChanges, waitingMessage } from "./guest-table-send.js";
import { countedName } from "./customer-menu-dish.js";
import {
  visibleTable,
  tableClosed,
  heading,
  tableTabs,
  orderPayments,
  billRows,
} from "./guest-table.js";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import { registerIcons } from "@waitron/ui/src/components/wt-icon.js";
import { styleMap } from "lit/directives/style-map.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { html, nothing, type TemplateResult } from "lit";
import {
  calendarDateKey,
  decimal,
  subtractDecimal,
  formatDayAndMonth,
  formatClockTime,
  guestMenuWords,
  formatMoney,
} from "@waitron/shared";
import type { CustomerMenuPage } from "./customer-menu-page.js";

export type CollectionAvailability = {
  departmentId?: string;
  departmentName?: string;
  venue?: { address: string };
  at: string;
  timeZone: string;
  ordering: { opensAt?: string | null; state: string };
  now?: { readyAt: string; menuVersionId: string } | null;
  times: { at: string; menuVersionId: string }[];
  menus: { menuVersionId: string; names: Record<string, string> }[];
};

registerIcons({
  "map-pin":
    "M8 0a6 6 0 0 0-6 6c0 4 6 10 6 10s6-6 6-10a6 6 0 0 0-6-6Zm0 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z",
  bag: "M5 4a3 3 0 0 1 6 0h2.5l1 11h-13l1-11H5Zm1.5 0h3a1.5 1.5 0 0 0-3 0ZM5 5.5H3.9l-.7 8h9.6l-.7-8H11v2H9.5v-2h-3v2H5Z",
});

function menuName(page: CustomerMenuPage, names: Record<string, string>) {
  return names[page.menu!.language] ?? names[page.defaultLanguage] ?? Object.values(names)[0];
}

export function collectionLabel(page: CustomerMenuPage, words: ReturnType<typeof guestMenuWords>) {
  const collection = page.collection;
  if (!collection) return {};
  const ready = page.collectionAt === null ? collection.now?.readyAt : page.collectionAt;
  const names = collection.menus?.find(
    (m) => m.menuVersionId === page.menu!.ordering?.edition,
  )?.names;
  const time = ready && formatClockTime(ready, collection.timeZone, words.language);
  const label =
    time &&
    (page.collectionAt === null
      ? words.text.collectNow + " · " + words.text.readyAbout!.replace("{time}", time)
      : time);
  return {
    time,
    departmentId: collection.departmentId,
    summary:
      !page.lostTime && label
        ? label + " · " + (names ? menuName(page, names) : page.menu!.name)
        : words.text.anotherTime,
  };
}

export function orderPlace(
  page: CustomerMenuPage,
  words: ReturnType<typeof guestMenuWords>,
  { time, summary }: ReturnType<typeof collectionLabel>,
  table: CustomerMenuPage["table"],
) {
  if (!page.chooseTime)
    return heading(
      words,
      page,
      page.orderState === "closed" || tableClosed(page.table),
      visibleTable(table),
    );
  const closed = page.orderState === "closed";
  const collection = page.collection;
  const department = collection?.departmentName;
  const from = department && words.text.orderFromDepartment!.replace("{name}", () => department);
  if (collection && !closed) {
    const warning =
      page.lostTime === "full" && page.collectionAt && time
        ? words.text.timeFull!.replace("{time}", time)
        : words.text.collectionTimeUnavailable!;
    return html`<button
        type="button"
        class="place"
        ?disabled=${page.sendingCollection}
        aria-haspopup="dialog"
        @click=${() => {
          page.choosingTime = true;
        }}
      >
        <wt-icon name="bag" size="lg" aria-hidden="true"></wt-icon>
        <span><strong>${from || words.text.collect}</strong> <span>${summary}</span></span>
        <wt-icon name="chevron-right" size="lg" aria-hidden="true"></wt-icon></button
      >${page.orderState === "failed" ? formMessage(words.text.checkFailed!) : page.lostTime ? formMessage(warning) : nothing}`;
  }
  const status =
    collection?.ordering.state === "paused" ? words.text.ordersPaused : words.text.ordersClosed;
  const timing = closed && collection && collectionOpening(collection, words);
  return html`<div class="place" role="status" ?data-closed=${closed}>
    <wt-icon name="bag" size="lg" aria-hidden="true"></wt-icon>
    <div>
      <strong>${from || (closed ? status : words.text.collect)}</strong>
      ${closed && from ? html`<div>${status}</div>` : nothing}
      ${timing ? html`<div>${timing}</div>` : nothing}
    </div>
  </div>`;
}

export function timeFoot(page: CustomerMenuPage, words: ReturnType<typeof guestMenuWords>) {
  return page.lostTime && page.orderState === "open"
    ? html`<wt-foot-button-bar class="order-bar"
        ><wt-button
          variant="primary"
          @click=${() => {
            page.choosingTime = true;
          }}
          >${words.text.chooseTime}</wt-button
        ></wt-foot-button-bar
      >`
    : nothing;
}

export function collectionSheet(page: CustomerMenuPage, words: ReturnType<typeof guestMenuWords>) {
  const collection = page.collection;
  if (!collection || !page.choosingTime || page.orderState === "closed") return nothing;
  const tile = (at: string | null, label: string, hint = "") =>
    html`<wt-choice-tile
      check-position="hidden"
      ?centered=${at !== null}
      .hint=${hint}
      .label=${label}
      .selected=${!page.lostTime && page.collectionAt === at}
      @click=${() => {
        page.choosingTime = false;
        page.chooseTime?.(at);
      }}
    ></wt-choice-tile>`;
  return html`<wt-step-sheet
    open
    modal
    focus-sheet
    .heading=${words.text.whenCollect}
    @wt-step-sheet-dismiss=${() => {
      page.choosingTime = false;
    }}
  >
    ${collection.now ? tile(null, words.text.collectNow!, words.text.readyAbout!.replace("{time}", formatClockTime(collection.now.readyAt, collection.timeZone, words.language))) : nothing}
    ${collection.menus.map(({ menuVersionId, names }) => {
      const times = collection.times.filter((time) => time.menuVersionId === menuVersionId);
      return times.length
        ? html`<h3 class="section-title">${menuName(page, names)}</h3>
            <div class="collection-times">
              ${times.map(({ at }) => tile(at, formatClockTime(at, collection.timeZone, words.language)))}
            </div>`
        : nothing;
    })}
    ${collection.venue?.address ? html`<div class="collection-address"><wt-icon name="map-pin" aria-hidden="true"></wt-icon>${collection.venue.address}</div>` : nothing}
  </wt-step-sheet>`;
}

export function statusPage(page: CustomerMenuPage) {
  const order = page.waitingOrder;
  const { text } = guestMenuWords(page.menu!.language, page.defaultLanguage);
  return html`<article
    data-theme=${page.appearance?.scheme ?? "light"}
    style=${styleMap(page.appearance?.tokens ?? {})}
  >
    ${
      order
        ? html`<section class="detail status-title">
            <h1 class="menu-title">${text.yourOrder}</h1>
            <div class="place">
              <wt-icon name="menu-map" size="lg" aria-hidden="true"></wt-icon>
              <div>
                <strong>${order.table.name}</strong>
                <div>${order.table.area}</div>
              </div>
            </div>
            <section class="guest-order">
              ${orderRows(order, text, page.menu!.language, page.awaitingPayment)}
            </section>
          </section>`
        : html`<header class="title-row status-title">
            <h1 class="menu-title">${page.collectionVenue ?? page.menu!.name}</h1>
            <slot name="header-actions"></slot>
          </header>`
    }
    <slot></slot>
  </article>`;
}

function orderRows(
  order: NonNullable<CustomerMenuPage["waitingOrder"]>,
  text: ReturnType<typeof guestMenuWords>["text"],
  language: string,
  accepted: boolean,
) {
  const owed =
    order.paid && order.originalTotal !== undefined && !accepted
      ? subtractDecimal(decimal(order.total), decimal(order.paid))
      : order.owed;
  return html`
    ${order.rows.map(
      (row) =>
        html`<div class="order-line waiting-dish">
          <span
            >${countedName(row.count, row)}${row.description ? html`<span class="description">${row.description}</span>` : nothing}</span
          ><span>${formatMoney(row.price, language)}</span>
        </div>`,
    )}
    ${
      order.paid
        ? orderPayments({ ...order, owed }, language, text.toReturn!)
        : html`<strong class="order-summary"
            ><span>${text.waitingOrderTotal}</span
            ><span>${formatMoney(order.total, language)}</span></strong
          >`
    }
  `;
}

export function tableOrders(
  page: CustomerMenuPage,
  words: ReturnType<typeof guestMenuWords>,
  money: (value: string) => string,
  menu: TemplateResult,
  change: Parameters<typeof billRows>[3],
) {
  const waiting = page.withdrawAction && page.waitingOrder;
  const message = page.awaitingPayment
    ? words.text.orderAcceptedPay
    : words.text[waitingMessage(waiting)];
  const { heading: unavailable, names, price } = orderChanges(waiting, words.text, words.language);
  const bill = (waiting ? visibleTable(page.table, !!waiting.paid) : page.table)?.bill;
  const contents = html`${
    waiting
      ? html`<div class="order-waiting" aria-live="polite" lang=${words.language}>${message}</div>
          ${unavailable ? html`<div class="paid-list"><strong lang=${words.language}>${unavailable}</strong><span>${names}</span></div>` : nothing}
          ${price ? html`<strong lang=${words.language}>${price}</strong>` : nothing}
          ${orderRows(waiting, words.text, page.menu!.language, page.awaitingPayment)}
          ${bill ? html`<h2 class="subheading order-summary" lang=${words.language}>${bill.name ?? words.text.billNumber!.replace("{n}", String(bill.number))}</h2>` : nothing}`
      : nothing
  }${bill ? billRows(bill, words, money, change) : nothing}`;
  return tableTabs(
    page.table?.table.name ?? waiting!.table.name,
    contents,
    page.menu!.language,
    words,
    menu,
    page,
  );
}

export function collectionOpening(
  collection: Pick<CollectionAvailability, "at" | "timeZone" | "ordering">,
  words: ReturnType<typeof guestMenuWords>,
) {
  let timing;
  if (collection.ordering.opensAt) {
    const {
      at,
      timeZone,
      ordering: { opensAt },
    } = collection;
    const day = calendarDateKey(opensAt, timeZone);
    const today = calendarDateKey(at, timeZone);
    const paused = collection.ordering.state === "paused";
    const template =
      day === today
        ? paused
          ? words.text.collectionBack
          : words.text.collectionToday
        : Date.parse(day) - Date.parse(today) === 86_400_000
          ? paused
            ? words.text.collectionBackTomorrow
            : words.text.collectionTomorrow
          : paused
            ? words.text.collectionBackOn
            : words.text.collectionOpens;
    timing = template!
      .replace("{day}", formatDayAndMonth(day, words.language))
      .replace("{time}", formatClockTime(opensAt, timeZone, words.language));
  }
  return timing;
}
