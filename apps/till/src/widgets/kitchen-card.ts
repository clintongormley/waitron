import type { HeldAllergies } from "../api/station-queue-types.js";
import { formatDayLength, type StationColour, type TimingBand } from "@waitron/shared";
import { css, html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { rowQuantitiesText } from "./row-quantities.js";
import { fill, t } from "../i18n/t.js";
import { kitchenAllergyMarker, tableAllergyBand } from "./kitchen-allergy-block.js";
import { ageAccentClasses, forgottenFlashStyles } from "./kitchen-board-parts.js";
import { stationColourDotStyles } from "./station-colour-dot.js";
import { orderNumber, orderNumberStyles } from "./order-number.js";
import { takeAwayMark, takeAwayMarkStyles } from "./take-away-mark.js";

interface CardOrder {
  orderNumber: number;
  formerNumbers?: number[];
  dining: string;
  places: readonly string[];
  counter?: boolean;
}

type Part = TemplateResult | typeof nothing;

interface KitchenCard {
  key: string;
  station?: string;
  stationColour?: StationColour;
  orders: readonly CardOrder[];
  groupId?: string;
  groupName?: string;
  course?: string;
  note?: Part;
  heldAllergies?: HeldAllergies;
  allergy: boolean;
  held: boolean;
  asked?: boolean;
  ready: boolean;
  band: TimingBand | null;
  ageFrom: number | null;
  now: number;
  reducedMotion?: boolean;
  notes?: readonly Part[];
  quantities?: readonly string[];
  body: TemplateResult;
  actions: readonly Part[];
  help: Part;
}

export function kitchenCard(card: KitchenCard): TemplateResult {
  const accent =
    card.held || card.band === null ? "" : ageAccentClasses(card.band, card.reducedMotion);
  const waiting = card.held ? "held" : card.asked ? "asked" : "";
  const places = [...new Set(card.orders.flatMap((order) => order.places))];
  const counter = card.orders.some((order) => order.counter);
  const joined = card.orders.length > 1;
  const duration =
    card.ageFrom === null
      ? null
      : formatDayLength(Math.max(0, Math.floor((card.now - card.ageFrom) / 60_000)));
  const head = html` <span class="ticket-title">
      ${counter ? html`<span class="counter">${t("station.counter")}</span>` : nothing}
      ${places.map((place) => html`<span class="label">${place}</span>`)}
      ${card.course ? html`<span class="course-name">${card.course}</span>` : nothing}
    </span>
    ${
      duration === null
        ? nothing
        : html`<span class="age"
            >${card.ready ? fill(t("table.row_ready_ago"), { ago: duration }) : duration}</span
          >`
    }
    <span class="ticket-meta">
      ${card.station === undefined ? nothing : html`<span class="station-tag" data-station-colour=${card.stationColour ?? nothing}><span class="station-dot" aria-hidden="true"></span>${card.station}</span>`}
      ${card.orders.map(
        (order) =>
          html`<span class="ticket-order">
            ${joined && order.places.length > 0 ? `${order.places.join(" · ")} · ` : nothing}
            <span class="number">${orderNumber(order.orderNumber, order.formerNumbers)}</span>
            ${order.dining === "takeaway" ? takeAwayMark() : nothing}
          </span>`,
      )}
      ${kitchenAllergyMarker(card.allergy)}
      ${card.groupName ? html`<span class="group-name">${card.groupName}</span>` : nothing}
      ${card.note ?? nothing}
    </span>`;
  const notes = card.notes?.filter((note) => note !== nothing) ?? [];
  const actions = card.actions.filter((action) => action !== nothing);
  return html`<article
    class="ticket help-anchor help-inset ${waiting} ${accent}${card.ready ? " card-ready" : ""}"
    data-card=${card.key}
    style=${styleMap({
      "--row-quantities":
        card.quantities === undefined ? undefined : rowQuantitiesText(card.quantities),
    })}
    data-order=${card.groupId === undefined ? nothing : card.orders[0]?.orderNumber}
    data-card-group=${card.groupId ?? nothing}
  >
    <div class="ticket-head">${head}</div>
    ${tableAllergyBand(card.heldAllergies)}
    ${notes.length === 0 ? nothing : html`<div class="ticket-notes">${notes}</div>`} ${card.body}
    ${actions.length === 0 ? nothing : html`<footer class="ticket-actions">${actions}</footer>`}
    ${card.help}
  </article>`;
}

export function kitchenOrderNote(note: string | null, billTag: string): Part {
  return note
    ? html`<p class="kitchen-note" data-kitchen-note>
        ${`${t("kitchen_note.heading")}${billTag}: ${note}`}
      </p>`
    : nothing;
}

export const kitchenCardStyles = [
  ...stationColourDotStyles,
  orderNumberStyles,
  takeAwayMarkStyles,
  css`
    .table-allergy {
      display: flex;
      gap: var(--wt-space-2);
      background: var(--wt-color-notice-danger-tint);
      color: var(--wt-color-danger);
      padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--card-inset);
      border-bottom: 1px solid var(--wt-color-border);
      line-height: 1.35;
      font-size: var(--wt-font-size-kitchen-detail);
      font-weight: var(--wt-font-weight-bold);
      overflow-wrap: anywhere;
    }
    .table-allergy svg {
      flex: none;
      width: calc(1.2 * var(--wt-font-size-kitchen-detail));
      height: calc(1.2 * var(--wt-font-size-kitchen-detail));
    }
    .table-allergy p {
      margin-block: 0;
    }
    .ticket {
      --card-edge: var(--wt-color-border);
      --card-inset: var(--wt-space-4);
      --age-fill: var(--wt-color-badge-neutral-tint);
      --age-ink: var(--wt-color-text);
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 1px solid var(--card-edge);
      border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
      background: var(--wt-color-surface);
    }

    .ticket:is(.held, .asked) {
      --card-edge: var(--wt-color-field-line);
      border-width: 2px;
      border-style: dashed;
      background: transparent;
    }

    .ticket.age-warm {
      --card-edge: var(--wt-color-warning);
      --age-fill: var(--wt-color-warning);
      --age-ink: var(--wt-color-on-warning);
    }

    .ticket:is(.age-overdue, .age-forgotten) {
      --card-edge: var(--wt-color-danger);
      --age-fill: var(--wt-color-danger);
      --age-ink: var(--wt-color-on-danger);
    }

    .ticket.card-ready:not(.age-overdue, .age-forgotten) {
      --card-edge: var(--wt-color-success);
      --age-fill: var(--wt-color-tab-ready-tint);
      --age-ink: var(--wt-color-badge-success-text);
    }

    .ticket:is(.age-warm, .age-overdue, .age-forgotten, .card-ready) {
      border-width: 3px;
    }

    ${forgottenFlashStyles}

    .ticket-head {
      display: flex;
      flex-wrap: wrap;
      gap: var(--wt-space-1) var(--wt-space-2);
      align-items: start;
      color: var(--wt-color-text);
      padding: var(--wt-space-3) var(--card-inset) var(--wt-space-2);
      border: 0;
      border-bottom: 1px solid var(--wt-color-border);
      text-align: start;
    }

    .ticket-title,
    .ticket-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--wt-space-1) var(--wt-space-2);
      overflow-wrap: anywhere;
    }

    .ticket-title {
      flex: 1 1 min-content;
      max-width: 100%;
      overflow-wrap: break-word;
      font-size: calc(var(--wt-font-size-md) * 30 / 14);
      font-weight: var(--wt-font-weight-kitchen-allergy);
      line-height: 1.15;
    }

    .ticket-title > * {
      min-width: 0;
    }

    .course-name {
      font-size: calc(var(--wt-font-size-md) * 21 / 14);
      font-weight: var(--wt-font-weight-bold);
    }

    .ticket-meta {
      flex-basis: 100%;
      column-gap: var(--wt-space-4);
      color: var(--wt-color-text-muted);
      font-size: calc(var(--wt-font-size-md) * 16 / 14);
    }

    .ticket-meta:has(.station-tag) {
      align-items: center;
      line-height: 1.25;
    }

    .station-tag {
      display: inline-flex;
      align-items: center;
      gap: var(--wt-space-2);
      min-block-size: 30px;
      min-inline-size: 0;
      box-sizing: border-box;
      padding: var(--wt-space-1) var(--wt-space-3);
      border-radius: 15px;
      background: var(--station-fill, var(--wt-color-badge-neutral-tint));
      color: var(--wt-color-text);
      font-weight: var(--wt-font-weight-bold);
      overflow-wrap: anywhere;
    }

    .ticket-order {
      min-width: 0;
    }

    .ticket-status {
      font-weight: var(--wt-font-weight-bold);
    }

    .age {
      margin-inline-start: auto;
      border-radius: var(--wt-radius-md);
      padding: var(--wt-space-1) var(--wt-space-3);
      line-height: 1.4;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      background: var(--age-fill);
      color: var(--age-ink);
      font-size: calc(var(--wt-font-size-md) * 20 / 14);
      font-weight: var(--wt-font-weight-kitchen-allergy);
    }

    .ticket-notes {
      padding-block: var(--wt-space-2);
      border-bottom: 1px solid var(--wt-color-border);
    }

    .ticket-notes,
    .ticket-actions {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-2);
      padding-inline: var(--card-inset);
    }

    .kitchen-note {
      margin: 0;
      font-size: var(--wt-font-size-kitchen-detail);
      color: var(--wt-color-text);
      overflow-wrap: anywhere;
    }

    wt-button.card-action {
      --wt-action-font-size: calc(var(--wt-font-size-md) * 23 / 14);
      --wt-action-weight: var(--wt-font-weight-kitchen-allergy);
    }

    wt-button.card-action-secondary {
      --wt-action-font-size: var(--wt-font-size-kitchen-note);
    }

    wt-button.card-action::part(button),
    wt-button.card-action-secondary::part(button) {
      min-height: calc(2 * var(--wt-space-6));
    }

    .ticket-actions {
      padding-block: var(--wt-space-3);
      border-top: 1px solid var(--wt-color-border);
    }
  `,
];
