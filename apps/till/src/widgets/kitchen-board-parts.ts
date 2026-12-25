import { registerIcons, visuallyHiddenStyles } from "@waitron/ui";
import {
  type LitElement,
  type ReactiveController,
  type TemplateResult,
  css,
  html,
  nothing,
  unsafeCSS,
} from "lit";
import {
  thousandthsToDecimal,
  type ProductAllergens,
  type StationColour,
  type TimingBand,
} from "@waitron/shared";
import type { ExpoItem } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import {
  type BoardMeasure,
  CARD_COLUMN_TEXT_WIDTHS,
  OVERVIEW_COLUMN_REMS,
  OVERVIEW_MIN_REMS,
} from "../state/kitchen-board-fit.js";
import type { ColumnKey } from "../state/kitchen-columns.js";
import type { OverviewRow } from "../state/kitchen-overview.js";
import { nutritionIcons } from "./nutrition-icons.js";
import { dishLineParts, kitchenExtraLabel, quantityText } from "./dish-format.js";
import { kitchenNoteLine, quantityCell, quantitySizerStyles, rowQuantity } from "./row-text.js";
import { kitchenExtraLine, kitchenExtraStyles } from "./kitchen-extra.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { optionAnswers } from "./option-snapshot.js";

registerIcons({
  "column-open": "M2 5.4 3.4 4 8 8.6 12.6 4 14 5.4 8 11.4Z",
  "column-closed": "M5.4 2 4 3.4 8.6 8 4 12.6 5.4 14 11.4 8Z",
});

/** Watches a zero-height line: changing the board layout also changes the host's height. */
export class BoardWidth implements ReactiveController {
  #resizing?: ResizeObserver;

  constructor(
    private readonly host: LitElement,
    private readonly measuredWidth: () => number | undefined,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#observe();
  }

  hostUpdated(): void {
    this.#observe();
  }

  hostDisconnected(): void {
    this.#resizing?.disconnect();
    this.#resizing = undefined;
  }

  #observe(): void {
    if (this.#resizing || !this.host.isConnected) return;
    const probe = this.host.renderRoot?.querySelector(".width-probe");
    if (!probe) return;
    this.#resizing = new ResizeObserver((entries) => {
      if (entries.at(-1)!.contentRect.width !== this.measuredWidth()) this.host.requestUpdate();
    });
    this.#resizing.observe(probe);
  }
}

export function ageAccentClasses(band: TimingBand, reducedMotion?: boolean): string {
  const reduced = reducedMotion ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return `age-${band}${band === "forgotten" && !reduced ? " flash" : ""}`;
}

export const forgottenFlashStyles = css`
  .age-forgotten.flash {
    animation: age-forgotten-flash var(--wt-duration-pulse-fast) ease-in-out infinite;
  }

  @keyframes age-forgotten-flash {
    50% {
      border-color: var(--wt-color-danger-pulse-dim);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .age-forgotten.flash {
      animation: none;
    }
  }
`;

export const kitchenBoardStyles = css`
  ${kitchenExtraStyles}
  ${quantitySizerStyles}

  :host {
    --board-md: calc(var(--wt-font-size-md) * var(--board-scale));
    --board-sm: calc(var(--wt-font-size-sm) * var(--board-scale));
    --board-kitchen-dish: calc(var(--wt-font-size-kitchen-dish) * var(--board-scale));
    --board-kitchen-count: calc(var(--wt-font-size-kitchen-count) * var(--board-scale));
    --board-kitchen-note: calc(var(--wt-font-size-kitchen-note) * var(--board-scale));
    --board-kitchen-detail: calc(var(--wt-font-size-kitchen-detail) * var(--board-scale));
  }
  :is(.kanban, .list, .column-tabs, .tab-panel, .notices, .empty-read-message) {
    --wt-font-size-md: var(--board-md);
    --wt-font-size-sm: var(--board-sm);
    --wt-font-size-kitchen-dish: var(--board-kitchen-dish);
    --wt-font-size-kitchen-count: var(--board-kitchen-count);
    --wt-font-size-kitchen-note: var(--board-kitchen-note);
    --wt-font-size-kitchen-detail: var(--board-kitchen-detail);
    font-size: var(--wt-font-size-md);
  }
  .width-probe {
    height: 0;
  }

  .items,
  .lines {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ticket {
    container: kitchen-ticket / inline-size;
  }

  .item,
  .line {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    align-items: start;
    gap: var(--wt-space-1);
  }

  .item,
  .line {
    padding: var(--wt-space-2) var(--card-inset);
    border: 0;
    background: transparent;
    color: var(--wt-color-text);
  }

  .item + .item,
  .lines > li:not(.after-period) + li {
    border-top: 1px solid var(--wt-color-border);
  }

  .ticket:not(.held) .item.held {
    border-top: 1px dashed var(--wt-color-field-line);
  }

  :is(.item, .line, .line-copy) > * {
    grid-column: 2;
    min-inline-size: 0;
  }

  :is(.item, .line, .line-copy) > :is(.item-name, .line-name) {
    display: grid;
    grid-column: 1 / span 2;
    grid-template-columns: fit-content(40%) minmax(0, 1fr);
    grid-template-columns: subgrid;
    min-width: 0;
    font-size: var(--wt-font-size-kitchen-dish);
    font-weight: var(--wt-font-weight-kitchen-dish);
    line-height: 1.25;
    overflow-wrap: break-word;
  }

  :is(.item, .line:not(.undoable)) > :is(.item-name, .line-name) {
    margin-inline-end: calc(-1 * var(--wt-space-3));
  }

  .row-qty {
    ${quantityCell}
    /* The finished row must reserve the quantity's displayed width when placing Undo. */
    inline-size: max-content;
    max-inline-size: calc(0.4 * (100cqi - 2 * var(--card-inset)));
    padding-inline-end: var(--wt-space-3);
    font-variant-numeric: tabular-nums;
  }

  .row-qty:is(:not([data-unit]), [data-own-unit]) {
    white-space: nowrap;
  }

  /* An amount in Waitron's own unit stays whole past the cap, and a count's name still lines up. */
  .ticket:has([data-own-unit]) .row-qty:is(:not([data-unit]), [data-own-unit]) {
    min-inline-size: min-content;
  }

  .row-sizer::after {
    font-size: inherit;
    font-weight: inherit;
    overflow-wrap: normal;
  }

  @container kitchen-ticket (${300 / 14}em <= inline-size < ${360 / 14}em) {
    .row-qty {
      inline-size: min-content;
      overflow-wrap: break-word;
    }
  }

  @container kitchen-ticket (inline-size < ${300 / 14}em) {
    .item,
    .line {
      grid-template-columns: minmax(0, 1fr);
    }

    :is(.item, .line, .line-copy) > * {
      grid-column: 1;
    }

    :is(.item, .line, .line-copy) > :is(.item-name, .line-name) {
      display: block;
      grid-column: 1;
    }

    .row-qty {
      max-inline-size: none;
      padding-inline-end: 0;
    }

    .row-sizer {
      display: none;
    }
  }

  .item-crossrefs,
  .line-crossrefs {
    display: flex;
    flex-direction: column;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  .dish-extras,
  .item-customisation,
  .line-customisation {
    font-size: var(--wt-font-size-kitchen-detail);
    overflow-wrap: break-word;
  }

  .dish-extras {
    padding-inline-start: 0;
  }

  .dish-extras > .modifier {
    padding-inline-start: var(--wt-space-3);
  }

  .modifier-answer {
    font-weight: var(--wt-font-weight-medium);
  }

  .modifier-answer,
  .item-note,
  .line-note {
    color: var(--wt-color-text);
  }

  .item-note,
  .line-note {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-1);
  }

  [data-note] > svg {
    flex: none;
    color: var(--wt-color-text-muted);
    width: var(--wt-font-size-kitchen-detail);
    height: var(--wt-font-size-kitchen-detail);
  }

  [data-note] > span {
    min-width: 0;
  }

  [data-item] .kitchen-allergy {
    font-size: var(--wt-font-size-kitchen-detail);
    font-weight: var(--wt-font-weight-kitchen-allergy);
  }

  .extra-allergens {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1);
    margin-inline-start: var(--wt-space-1);
  }

  [data-item-allergens] wt-icon,
  .extra-allergens wt-icon {
    width: var(--wt-font-size-kitchen-dish);
    height: var(--wt-font-size-kitchen-dish);
  }

  .ticket .kitchen-allergy-marker {
    padding-block: calc(var(--wt-space-1) + 1px);
  }

  .dish-state,
  .allergen-label {
    font-size: calc(var(--wt-font-size-md) * 16 / 14);
    color: var(--wt-color-text-muted);
  }

  .dish-state {
    font-weight: var(--wt-font-weight-medium);
  }

  .dish-ready {
    color: var(--wt-color-badge-success-text);
    font-weight: var(--wt-font-weight-kitchen-dish);
  }

  .allergen-label {
    font-weight: var(--wt-font-weight-bold);
  }

  .item-allergens,
  .line-allergens {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-2);
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }

  .visually-hidden {
    ${visuallyHiddenStyles}
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    min-width: 0;
  }

  :is(.kanban, .list, .column-tabs, .tab-panel, .notices, .empty-read-message) {
    opacity: var(--kitchen-board-opacity, 1);
  }
  .kanban {
    container: kitchen-columns / inline-size;
  }

  .kanban .column {
    flex: 1 0 calc(${unsafeCSS(CARD_COLUMN_TEXT_WIDTHS)} * var(--wt-font-size-md));
  }

  .kanban .column-overview {
    container: kitchen-overview / inline-size;
    flex-basis: calc(${unsafeCSS(`${OVERVIEW_MIN_REMS}rem`)} * var(--board-scale));
    max-width: calc(${unsafeCSS(`${OVERVIEW_COLUMN_REMS}rem`)} * var(--board-scale));
  }

  @container kitchen-columns (inline-size <= 75rem) {
    .kanban .column-overview {
      flex-grow: 0;
    }
  }

  @container kitchen-overview (inline-size < ${208 / 14}em) {
    .column-overview:not(.collapsed) .column-count {
      --wt-space-2: var(--wt-space-1);
    }

    .column-overview:not(.collapsed) .column-toggle {
      gap: var(--wt-space-1);
      padding-inline: var(--wt-space-1);
    }
  }

  .kanban .column.collapsed {
    flex: 0 0 var(--wt-tap-min);
  }

  /* A tab panel or the narrow list spans the board, so a name would sit across the screen from its count. */
  .tab-panel .overview,
  .list .overview {
    max-width: calc(${unsafeCSS(CARD_COLUMN_TEXT_WIDTHS)} * var(--wt-font-size-md));
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    .tab-panel .overview,
    .list .overview {
      max-width: none;
    }
  }

  .overview {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    list-style: none;
  }

  .overview:not(:has(li)) {
    padding-block: var(--wt-space-2);
  }

  .overview-row {
    display: flow-root;
    line-height: 1.3;
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
  }

  .overview-row + .overview-row {
    border-top: 1px solid var(--wt-color-border);
  }

  .overview-name .station-dot {
    margin-inline-end: var(--wt-space-1);
    vertical-align: middle;
  }

  .overview-name {
    padding-inline-end: calc(var(--wt-font-size-kitchen-detail) + var(--wt-space-3));
    display: block;
    overflow-wrap: anywhere;
    font-size: var(--wt-font-size-kitchen-detail);
    font-weight: var(--wt-font-weight-kitchen-dish);
  }

  .overview-making,
  .overview-held {
    float: right;
    margin-inline-start: var(--wt-space-3);
  }

  .overview-making {
    font-variant-numeric: tabular-nums;
    font-size: var(--wt-font-size-kitchen-count);
    font-weight: var(--wt-font-weight-kitchen-allergy);
  }

  .overview-held {
    clear: right;
    text-align: end;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-kitchen-note);
    font-weight: var(--wt-font-weight-bold);
  }

  @container kitchen-overview (inline-size < ${208 / 14}em) {
    .overview-row {
      display: flex;
      flex-flow: row-reverse wrap;
      align-items: baseline;
    }

    .overview-name {
      flex: 1 1 min-content;
      max-width: 100%;
      padding-inline-end: 0;
      overflow-wrap: break-word;
    }

    .overview-held {
      order: 1;
      flex-basis: 100%;
      margin-inline-start: 0;
    }
  }

  .column-heading {
    display: flex;
    margin: 0 0 var(--wt-space-1);
    font-size: var(--wt-font-size-kitchen-detail);
    font-weight: var(--wt-font-weight-kitchen-dish);
    color: var(--wt-color-text);
  }

  .collapsed .column-heading {
    flex: 1;
    margin: 0;
  }

  .column-toggle {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--wt-space-2);
    min-width: 0;
    min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
    margin: 0;
    padding: 0 var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .column-title {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .column-count {
    flex-shrink: 0;
    --wt-font-size-sm: calc(var(--wt-font-size-md) * 17 / 14);
    font-variant-numeric: tabular-nums;
  }

  .column-chevron {
    flex-shrink: 0;
    margin-inline-start: auto;
    color: var(--wt-color-text-muted);
  }

  .kanban .collapsed .column-toggle {
    gap: var(--wt-space-1);
    padding: var(--wt-space-2) 0;
    writing-mode: vertical-rl;
  }

  .kanban .collapsed .column-chevron {
    order: -1;
    margin-inline-start: 0;
  }

  .collapsed .column-toggle[data-late] {
    box-shadow: inset 0 var(--wt-space-1) 0 var(--wt-color-danger);
  }

  .held-part {
    margin: var(--wt-space-3) 0 var(--wt-space-1);
    font-size: calc(var(--wt-font-size-md) * 16 / 14);
    font-weight: var(--wt-font-weight-kitchen-dish);
    color: var(--wt-color-text-muted);
  }
`;

/** The host's width and sizes, read before a drawing so the first is already the right layout. */
export function measureBoard(host: HTMLElement, textScale: number): BoardMeasure {
  const own = getComputedStyle(host);
  const px = (token: string) => parseFloat(own.getPropertyValue(token));
  return {
    width: host.getBoundingClientRect().width,
    textScale,
    textPx: parseFloat(own.fontSize) * textScale,
    remPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
    tapMinPx: px("--wt-tap-min"),
    gapPx: px("--wt-space-3"),
  };
}

function dishCount(thousandths: number): string {
  return quantityText(thousandthsToDecimal(thousandths));
}

export function overviewList(
  rows: readonly OverviewRow[],
  names?: ReadonlyMap<string, string>,
  colours?: ReadonlyMap<string, StationColour | undefined>,
): TemplateResult {
  const stations = names ? [...names] : [];
  return html`<ul class="overview" data-overview>
    ${rows.map((row) => {
      const making = dishCount(row.making);
      const held =
        row.held > 0 ? t("station.overview_held").replace("{n}", dishCount(row.held)) : "";
      return html`<li class="overview-row" data-overview-row>
        <span class="overview-making" data-overview-making aria-hidden="true">${making}</span>
        ${held ? html`<span class="overview-held" data-overview-held aria-hidden="true">${held}</span>` : nothing}
        <span class="overview-name"
          >${stations.map(([id, name]) => {
            return !row.stationIds?.includes(id)
              ? nothing
              : html`<span
                  class="station-dot"
                  role="img"
                  aria-label=${name}
                  data-station-colour=${colours?.get(id) ?? nothing}
                ></span>`;
          })}${row.name}</span
        ><span class="visually-hidden">${making}${held ? `, ${held}` : ""}</span>
      </li>`;
    })}
  </ul>`;
}

/** The count's words while late: "1, 1 late" in one hidden span, as the drawn count is hidden
 * then; a hidden span after the drawn count puts a space before its comma in Chromium's name. */
function lateWords(count: number, late: number): TemplateResult | typeof nothing {
  if (late === 0) return nothing;
  return html`<span class="visually-hidden"
    >${count}, ${t("station.late").replace("{n}", String(late))}</span
  >`;
}

/** One button template for both states, so a redraw keeps the focused element. */
export function columnHeading(
  key: ColumnKey,
  title: string,
  count: number,
  collapsed: boolean,
  onToggle: () => void,
  late = 0,
): TemplateResult {
  return html`<h2 class="column-heading">
    <button
      class="column-toggle"
      data-column-toggle=${key}
      ?data-late=${late > 0}
      aria-expanded=${collapsed ? "false" : "true"}
      @click=${onToggle}
    >
      <span class="column-title">${title}</span>
      <wt-lozenge class="column-count" data-column-count aria-hidden=${late > 0 ? "true" : nothing}
        >${count}</wt-lozenge
      >${lateWords(count, late)}<wt-icon
        class="column-chevron"
        name=${collapsed ? "column-closed" : "column-open"}
        aria-hidden="true"
      ></wt-icon>
    </button>
  </h2>`;
}

/** The heading over a column's held cards, below its other cards. */
export function heldPart(count: number): TemplateResult {
  return html`<h3 class="held-part" data-held-part>
    ${t("pass.column.held")}<span aria-hidden="true"> ·</span>
    <span data-held-count>${count}</span>
  </h3>`;
}

export type KitchenDishParts = ReturnType<typeof kitchenDishParts>;

export function kitchenDishParts(line: Parameters<typeof dishLineParts>[0], name: string) {
  const parts = dishLineParts(line, name);
  return { ...parts, ownUnit: parts.unit && line.hardwareUnit != null };
}

/** The amounts a card's quantity column makes room for: a count, or an amount in Waitron's own unit,
 * kept whole. */
export const cardQuantities = (dishes: readonly KitchenDishParts[]): string[] =>
  dishes.map(({ quantity, unit, ownUnit }) =>
    unit && !ownUnit ? quantity : quantity.replaceAll(" ", "\u00a0"),
  );

export function kitchenDishName(
  dish: KitchenDishParts,
  prefix: string,
  stationDetails?: TemplateResult,
): TemplateResult {
  const name = html`<span class="dish-name"> ${dish.name}</span>`;
  return html`<span class="${prefix}-name"
    >${rowQuantity(dish.quantity, dish.unit, dish.ownUnit)}${
      stationDetails === undefined
        ? name
        : html`<span class="dish-name-copy"
            >${name}<span class="dish-name-details">${stationDetails}</span></span
          >`
    }</span
  >`;
}

/** What a dish's sub-lines read, on the station's items and the pass's alike. */
type DishLines = Pick<ExpoItem, "id" | "note" | "asServed" | "modifiers" | "optionSnapshots">;

/** `prefix` names the sub-lines' classes: `line` on the station, `item` on the pass. */
export function dishNote(item: DishLines, prefix: string): TemplateResult | typeof nothing {
  const note = item.note ?? null;
  if (note === null || note === "") return nothing;
  return html`<span class="${prefix}-customisation" data-item-customisation=${item.id}>
    ${kitchenNoteLine(note, `${prefix}-note`)}
  </span>`;
}

/** The dish's own allergen profile; each extra's own allergens are drawn beside the extra. */
export function dishAllergens(item: DishLines, prefix: string): TemplateResult | typeof nothing {
  const allergens = item.asServed?.allergens ?? {};
  if (Object.keys(allergens).length === 0) return nothing;
  return html`<span class="${prefix}-allergens" data-item-allergens=${item.id}>
    <span class="allergen-label">${t("allergens.contains")}</span>
    ${nutritionIcons(allergens, [], { size: "lg" })}
  </span>`;
}

export function kitchenExtraAllergens(
  allergens: ProductAllergens | null | undefined,
  dataTest: string,
): TemplateResult | typeof nothing {
  if (!allergens || Object.keys(allergens).length === 0) return nothing;
  return html`<span class="extra-allergens" data-test=${dataTest}
    >${nutritionIcons(allergens, [], { size: "lg" })}</span
  >`;
}

/** A cook reads the kitchen wording of an answer and an extra's kitchen name, neither of which
 * carries per-language text. */
export function dishModifiers(item: DishLines, prefix: string): TemplateResult | typeof nothing {
  const modifiers = item.modifiers ?? [];
  const answers = optionAnswers(item.optionSnapshots, { reads: "kitchen" });
  if (modifiers.length === 0 && answers.length === 0) return nothing;
  return html`<span class="${prefix}-modifiers dish-extras">
    ${answers.map((answer) => html`<span class="modifier-answer">${answer}</span>`)}
    ${modifiers.map((modifier, i) =>
      kitchenExtraLine(
        kitchenExtraLabel(modifier),
        kitchenExtraAllergens(modifier.addAllergens, `item-modifier-allergens-${item.id}-${i}`),
      ),
    )}
  </span>`;
}
