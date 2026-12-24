import { css, html, nothing, type TemplateResult } from "lit";
import { formatDayLength, formatMoney, formatRecentMinute } from "@waitron/shared";
import { counterPreparationAlert } from "../state/counter-ready.js";
import { latenessJob } from "../state/floor-look.js";
import type { CounterPreparationTiming, CounterWaitingOrder } from "../api/orders-api.js";
import { clockTime, currentLocale, t } from "../i18n/t.js";
import type { OrderPreviewItem } from "../api/orders-api.js";
import { dishQuantityText } from "./dish-format.js";
import { orderNumber } from "./order-number.js";

type RowOrder = {
  id: string;
  orderNumber: number;
  settledAt?: string | null;
  formerNumbers?: number[];
  items: OrderPreviewItem[];
};

interface CounterFloorRowOptions {
  label: string | null;
  open: () => void;
  amount?: string;
  ready?: boolean;
  collection?: CounterWaitingOrder["collection"];
  outstanding?: string;
  action?: TemplateResult;
  detail?: TemplateResult;
  preview?: { expanded: boolean; content: TemplateResult };
  minutesSince?: string | null;
  preparationTiming?: CounterPreparationTiming;
  unpaid?: boolean;
  unsent?: number;
}

const SEPARATOR = html`<span class="separator"> · </span>`;

export function counterBalance(outstanding: string) {
  return outstanding.startsWith("-")
    ? `${t("bill_pay.overpaid")} ${formatMoney(outstanding.slice(1), currentLocale())}`
    : t("table.bill_to_pay").replace("{amount}", formatMoney(outstanding, currentLocale()));
}

function counterDishLabels(order: RowOrder) {
  return order.items.map(({ quantity, name, unitName }) =>
    dishQuantityText(name, quantity, unitName),
  );
}

export function counterDishSummary(order: RowOrder) {
  return counterDishLabels(order).join(", ");
}

export function counterFloorRow(order: RowOrder, now: number, options: CounterFloorRowOptions) {
  const { label, open, amount, outstanding, action, preview, minutesSince, unpaid } = options;
  const { collection } = options;
  const due =
    collection &&
    Math.max(Date.parse(collection.prepareAt), order.settledAt ? Date.parse(order.settledAt) : 0);
  const lateStart =
    !options.ready &&
    due !== undefined &&
    (collection?.releasedAt ? Date.parse(collection.releasedAt) : now) - due >= 60_000;
  const online = collection
    ? html`<span class="online">${t("counter.online")}${SEPARATOR}</span>`
    : nothing;
  const flags = collection?.soldOut
    ? html`<span class="collection-flags" data-preparation-alert="overdue"
        ><span class="lateness">${t("menu.sold_out")}: ${collection.soldOut.join(", ")}</span></span
      >`
    : nothing;
  const dishes = options.detail || preview?.expanded ? null : counterDishLabels(order);
  const since = minutesSince == null ? undefined : Date.parse(minutesSince);
  const elapsed = lateStart ? due : since;
  const minutes =
    elapsed === undefined
      ? null
      : formatDayLength(Math.max(0, Math.floor((now - elapsed) / 60_000)));
  const alert =
    (since === undefined ? undefined : counterPreparationAlert(options.preparationTiming, now)) ??
    (lateStart ? "overdue" : undefined);
  const lateness =
    alert === undefined || elapsed === undefined
      ? undefined
      : lateStart && new Date(elapsed).toDateString() !== new Date(now).toDateString()
        ? {
            text: `${t("signal.wait_overdue")} ·`,
            time: formatRecentMinute(elapsed, currentLocale(), { now: new Date(now) }),
          }
        : latenessJob(alert, elapsed, now);
  const unpaidText = unpaid ? t("counter.floor_not_paid") : null;
  const notSent = !!options.unsent;
  const hasMeta = unpaidText !== null || notSent || minutes !== null;
  const labels =
    dishes === null
      ? nothing
      : html`<span class="dishes"
          >${dishes.map((dish, index) => html`${index ? ", " : nothing}<span>${dish}</span>`)}</span
        >`;
  const separator = hasMeta && dishes?.length ? SEPARATOR : nothing;
  const dishLine = collection
    ? html`<span class="online-dishes">${labels}${separator}</span>`
    : labels;
  const previewId = `preview-${order.id}`;
  return html`<div
    class="order counter-list-row"
    data-waiting-order=${order.id}
    @click=${(event: MouseEvent) => {
      if (
        event.target === event.currentTarget ||
        (event.target instanceof Element &&
          event.target.closest(".meta")?.parentElement === event.currentTarget)
      )
        open();
    }}
  >
    <button
      type="button"
      class="summary"
      aria-expanded=${preview === undefined ? nothing : String(preview.expanded)}
      aria-controls=${preview === undefined ? nothing : previewId}
      aria-describedby=${amount === undefined ? nothing : `amount-${order.id}`}
      @click=${open}
    >
      <span class="number"
        >${orderNumber(order.orderNumber, order.formerNumbers, true)}${
          label ? html`<span class="order-name"> · ${label}</span>` : nothing
        }</span
      >
      ${
        options.detail
          ? html`<span class="state">${options.detail}</span>`
          : dishes === null && !hasMeta && !collection
            ? nothing
            : html`<span class="state">
                ${online}${dishLine}${
                  hasMeta
                    ? html`<span class="elapsed" data-preparation-alert=${alert ?? nothing}
                        >${collection ? nothing : separator}${unpaidText === null ? nothing : html`<span><span class="unpaid">${unpaidText}</span>${notSent || minutes ? SEPARATOR : nothing}</span>`}${!notSent ? nothing : html`<span>${t("counter.floor_not_sent")}${minutes ? SEPARATOR : nothing}</span>`}${minutes === null ? nothing : lateness === undefined ? html`<span class="minutes">${minutes}</span>` : html`<span class="lateness">${lateness.text} <span class="minutes">${lateness.time}</span></span>`}</span
                      >`
                    : nothing
                }
                ${flags}
                ${collection?.slipMissing ? html`<span class="collection-flags slip-missing">${t("counter.slip_missing")}</span>` : nothing}
              </span>`
      }
    </button>
    ${
      action ??
      (amount === undefined
        ? nothing
        : html`<span class="meta" id=${`amount-${order.id}`}>
            ${collection ? html`<strong>${clockTime(Date.parse(collection.wantedAt))}</strong>` : formatMoney(amount, currentLocale())}${
              outstanding === undefined
                ? nothing
                : html`<span class="amount-due"> ${counterBalance(outstanding)} </span>`
            }
          </span>`)
    }
    ${
      preview === undefined
        ? nothing
        : html`<div class="order-preview" id=${previewId} ?hidden=${!preview.expanded}>
            ${preview.expanded ? preview.content : nothing}
          </div>`
    }
  </div>`;
}

export function counterListPayButton(amount: string, scope: string, activate: () => void) {
  const label = t("bill_pay.amount_pay").replace("{amount}", formatMoney(amount, currentLocale()));
  return html`<wt-button
    variant="primary"
    data-waiting-pay
    aria-label=${`${label} ${scope}`}
    @click=${activate}
    >${label}</wt-button
  >`;
}

export const counterListRowStyles = css`
  :host {
    display: block;
  }
  .counter-list-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    row-gap: var(--wt-space-3);
    border-block-end: 1px solid var(--wt-color-border);
    column-gap: var(--wt-space-2);
    padding-block: 0;
    padding-inline: 0 var(--wt-space-3);
    cursor: pointer;
    background: var(--wt-color-surface);
  }
  .counter-list-row .summary {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: var(--wt-space-1);
    min-width: 0;
    padding: var(--wt-space-2) 0 var(--wt-space-2) var(--wt-space-4);
    min-block-size: calc(
      var(--wt-tap-min) + var(--wt-space-4) + var(--wt-space-1) - var(--wt-field-line-width)
    );
  }
  .counter-list-row .number {
    font-weight: var(--wt-font-weight-bold);
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }
  .counter-list-row .number,
  .counter-list-row .state {
    display: flex;
    min-inline-size: 0;
    white-space: pre;
  }
  .counter-list-row .was,
  .counter-list-row .order-name,
  .counter-list-row .dishes {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .counter-list-row .state,
  .counter-list-row .elapsed {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  /* The dishes shrink to their minimum before a piece of the words moves, whole, to the next line;
   * the words' pieces are the line's own flex items, so a moved piece has the line's full width. */
  .counter-list-row .state {
    flex-wrap: wrap;
  }
  .counter-list-row .collection-flags {
    white-space: normal;
    flex-basis: 100%;
    overflow-wrap: anywhere;
  }
  .counter-list-row .state .dishes {
    flex: 1 1 calc(var(--wt-space-5) + var(--wt-space-1));
    max-inline-size: max-content;
  }
  /* The separator travels with the dishes when the Handed over button narrows the line. */
  .counter-list-row .online-dishes {
    display: flex;
    min-inline-size: 0;
    flex: 1 1 14ch;
    max-inline-size: max-content;
  }
  .counter-list-row .online-dishes .dishes {
    flex-basis: auto;
  }
  /* An ellipsis can hide a whole dish, including the first, but never just its amount. */
  .counter-list-row .dishes::before {
    content: "";
    display: inline-block;
  }
  .counter-list-row .dishes > span {
    display: inline-block;
  }
  .counter-list-row .elapsed {
    display: contents;
  }
  /* Only where the words are wider than a whole line does the time go below the word. */
  .counter-list-row .lateness,
  .counter-list-row .slip-missing {
    font-weight: var(--wt-font-weight-bold);
    white-space: normal;
  }
  .counter-list-row .minutes {
    white-space: pre;
  }
  .counter-list-row .slip-missing,
  [data-preparation-alert="overdue"] .lateness {
    color: var(--wt-color-warning);
  }
  [data-preparation-alert="forgotten"] .lateness {
    color: var(--wt-color-danger);
  }
  .counter-list-row .meta {
    font-variant-numeric: tabular-nums;
    color: var(--wt-color-text);
    white-space: nowrap;
    text-align: end;
  }
  .counter-list-row .amount-due {
    display: block;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .counter-list-row:has(> .summary[aria-expanded="true"]) {
    background: var(--wt-color-surface-lifted);
  }
  .counter-list-row .order-preview {
    cursor: auto;
  }
  .counter-list-row .order-preview > ul {
    padding-inline: var(--wt-space-4);
  }
  .counter-list-row .order-preview .controls {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--wt-space-2);
    margin-inline-start: auto;
    padding: var(--wt-space-2) var(--wt-space-4);
  }
`;
