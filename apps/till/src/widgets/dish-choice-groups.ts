import { css, html, nothing, type TemplateResult } from "lit";
import { menuSheetHeadingStyles } from "@waitron/ui/src/components/menu-sheet-styles.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-stepper.js";
import {
  groupError,
  fieldFeedbackStyles,
  currentContentLanguages,
  formatDecimalInput,
  visuallyHiddenStyles,
} from "@waitron/ui";
import { compareDecimal, decimal, formatMoney, toScale } from "@waitron/shared";
import { staffUnitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { choiceRule, type ChoiceRuleSource } from "../state/choice-rule.js";
import { quantityPlaces } from "../state/order-line.js";
import { quantityText } from "./dish-format.js";
import { extraNutrition } from "./diet-badges.js";
import { rowUnitPrice } from "./product-name.js";
import type { TillProduct } from "../api/menu-api.js";
import type { OfferedExtraItem, OfferedExtrasList, OfferedOptionsList } from "../api/client.js";

/**
 * One group of a dish's choices: its heading and its tiles. Render helpers rather than a custom
 * element, so the tiles sit in the picker's own shadow root, where its tests find them; the picker
 * owns what is chosen and re-checks every rule in its handlers, since a click on a disabled tile's
 * host still arrives.
 */

export const dishChoiceGroupStyles = css`
  ${fieldFeedbackStyles}
  .choice-group[aria-invalid] {
    margin: var(--wt-space-4) var(--dish-options-inset, 0px);
    scroll-margin-block: var(--wt-space-1);
  }
  .choice-group[aria-invalid] .choice-heading {
    padding-block-start: 0;
  }
  .choice-group[aria-invalid] .choice-tiles {
    padding-inline: 0;
  }
  .choice-group[aria-invalid] .choice-text {
    padding-inline: calc(var(--dish-options-text-inset) - var(--dish-options-inset));
  }
  .choice-heading {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-2);
    padding: var(--wt-space-4) var(--dish-options-text-inset, var(--wt-space-4)) var(--wt-space-2);
  }

  .choice-heading-name {
    ${menuSheetHeadingStyles}
    padding: 0;
  }

  .choice-heading-rule {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .choice-tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
    padding-inline: var(--dish-options-inset, var(--wt-space-3));
  }

  /* A name wraps only at its spaces: a word is cut only when it is wider than the whole line, and
     then at the line's end rather than past the tile's edge. Except where the price may drop under
     the name, the containment lets the name's column narrow below its longest word, so a too-wide
     word cannot push the price out of the tile. */
  .choice-tiles wt-choice-tile::part(label) {
    overflow-wrap: break-word;
  }

  .choice-tiles wt-choice-tile:not([hint-drops])::part(label) {
    contain: inline-size;
  }

  .choice-tiles wt-choice-tile::part(hint) {
    font-size: var(--wt-font-size-sm);
  }

  .choice-tiles wt-choice-tile:not([hint-drops])::part(hint) {
    white-space: nowrap;
  }

  /* A tile takes its row's height, and picking it moves nothing: a tile without a price keeps its
     check's room at its end whether chosen or not, as the frame draws it; a priced tile's check sits
     in its top end corner, so a price beside the name still ends at the tile's end. */
  .choice-tiles wt-choice-tile::part(button) {
    position: relative;
    block-size: 100%;
  }

  .choice-tiles wt-choice-tile:not(.chosen)::part(check) {
    visibility: hidden;
  }

  .choice-tiles wt-choice-tile.priced::part(check) {
    position: absolute;
    inset-block-start: var(--wt-space-1);
    inset-inline-end: var(--wt-space-1);
  }

  .choice-detail {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-2);
  }

  .choice-detail .single-piece {
    ${visuallyHiddenStyles}
  }

  .choice-detail .allergen-chip {
    white-space: nowrap;
  }

  .choice-refusal {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--wt-color-danger);
    font-weight: var(--wt-font-weight-bold);
  }

  .counted-choice {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    box-sizing: border-box;
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-3));
    padding-inline: calc(var(--wt-space-4) - 2 * var(--wt-field-line-width)) var(--wt-space-2);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    font-size: var(--wt-font-size-lg);
  }

  .counted-choice.chosen {
    padding-inline-start: calc(
      var(--wt-space-4) - var(--wt-field-line-width) - var(--wt-field-line-width-active)
    );
    border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    background: var(--wt-color-surface-lifted);
  }

  .counted-choice.chosen .counted-choice-name {
    font-weight: var(--wt-font-weight-bold);
  }

  .counted-choice-label {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-inline-size: 0;
  }

  .counted-choice-name {
    font-weight: var(--wt-font-weight-medium);
    overflow-wrap: break-word;
    contain: inline-size;
  }

  .counted-choice-label [slot="detail"],
  .counted-choice-hint {
    color: var(--wt-color-text-muted);
  }

  .counted-choice-label [slot="detail"] {
    font-size: var(--wt-font-size-sm);
  }

  .counted-choice-hint {
    font-size: var(--wt-font-size-sm);
    white-space: nowrap;
  }
`;

function tileClass(chosen: boolean, priced: boolean): string {
  return [chosen ? "chosen" : "", priced ? "priced" : ""].filter(Boolean).join(" ");
}

function renderGroup(
  name: string,
  source: ChoiceRuleSource,
  choices: unknown,
  missingId?: string,
): TemplateResult {
  const rule = choiceRule(source);
  const min = source.kind === "extras" ? source.minPicks : 1;
  const prompt =
    source.kind !== "extras" || source.maxPicks === 1
      ? "modifier.choose_one"
      : source.maxPicks === min
        ? "modifier.choose_exact"
        : "modifier.choose_minimum";
  const errorId = missingId ? `choice-error-${missingId}` : undefined;
  return html`<div
    class="choice-group"
    role="group"
    aria-label=${`${name}, ${rule}`}
    aria-description=${min ? t("form.required") : nothing}
    ${groupError(errorId)}
  >
    <div class="choice-heading choice-text" aria-hidden="true">
      <span
        ><span class="choice-heading-name">${name}</span
        >${min ? html`<span class="required">*</span>` : nothing}</span
      >
      <span class="choice-heading-rule">${rule}</span>
    </div>
    <div class="choice-tiles">${choices}</div>
    ${errorId ? html`<p class="error choice-text" id=${errorId}>${fill(t(prompt), { name, n: String(min) })}</p>` : nothing}
  </div>`;
}

export interface VariantChoice extends Pick<TillProduct, "unit" | "pricingUnit"> {
  id: string;
  name: string;
  unitPrice: string;
  available: boolean;
}

/** A size shows its full price with its own unit, never "+€…": it replaces the dish's price rather
 * than adding to it. */
export function renderVariantChoices(props: {
  variants: readonly VariantChoice[];
  selectedId: string;
  onPick: (variantId: string) => void;
}): TemplateResult {
  return renderGroup(
    t("modifier.variant"),
    { kind: "variants" },
    props.variants.map(
      (variant) =>
        html`<wt-choice-tile
          id="variant-${variant.id}"
          .label=${variant.name}
          .hint=${rowUnitPrice(variant)}
          class=${tileClass(props.selectedId === variant.id, true)}
          hint-drops
          label-weight="medium"
          .selected=${props.selectedId === variant.id}
          .disabled=${!variant.available}
          @click=${() => props.onPick(variant.id)}
        ></wt-choice-tile>`,
    ),
  );
}

export function renderOptionChoices(props: {
  attempted?: boolean;
  list: OfferedOptionsList;
  selectedId: string | undefined;
  onPick: (labelId: string) => void;
}): TemplateResult {
  const { list } = props;
  return renderGroup(
    list.name,
    list,
    list.labels.length === 0
      ? html`<p class="choice-refusal" role="alert">
          ${list.name}: ${t("modifier.unavailable_choices")}
        </p>`
      : list.labels.map(
          (label) =>
            html`<wt-choice-tile
              id="label-${list.id}-${label.id}"
              class=${tileClass(props.selectedId === label.id, false)}
              label-weight="medium"
              .label=${label.name}
              .selected=${props.selectedId === label.id}
              @click=${() => props.onPick(label.id)}
            ></wt-choice-tile>`,
        ),
    props.attempted &&
      list.labels.length &&
      !list.labels.some((label) => label.id === props.selectedId)
      ? list.id
      : undefined,
  );
}

/** The amount one pick supplies, such as "1 ea", or "" for an extra that names none. */
function extraPortion(item: OfferedExtraItem): string {
  if (item.portion === undefined || item.unit === undefined) return "";
  if (item.unit.hardwareUnit) return quantityText(item.portion, item.unit);
  const places = Math.max(item.unit.precision, quantityPlaces(item.portion));
  const amount = formatDecimalInput(toScale(decimal(item.portion), places), currentLocale());
  const unit = staffUnitPresentation(
    item.unit,
    currentLocale(),
    currentContentLanguages(),
  ).abbreviation;
  return `${amount}${unit ? ` ${unit}` : ""}`;
}

/** One of something counted whole tells the waiter nothing, so it is not drawn; it is still read out. */
function singlePiece(item: OfferedExtraItem): boolean {
  const { portion, unit } = item;
  return (
    portion !== undefined &&
    unit !== undefined &&
    compareDecimal(decimal(portion), decimal("1")) === 0 &&
    unit.precision === 0 &&
    unit.measure !== true &&
    unit.hardwareUnit === null
  );
}

/** The staff name with the amount one pick supplies, as the order line will show it. */
export function extraChoiceName(item: OfferedExtraItem): string {
  const portion = extraPortion(item);
  return portion === "" ? item.name : `${item.name} · ${portion}`;
}

/** A free extra shows no price at all: "+€0.00" beside a bread roll reads as a charge. */
function extraHint(item: OfferedExtraItem): string {
  return Number(item.price) !== 0 ? `+${formatMoney(item.price, currentLocale())}` : "";
}

/** The small line under an extra's name: the amount one pick supplies, then its allergens. Allergens
 * only: the owner asked for declared-allergen labels, so no diet badge is drawn. */
function extraDetail(list: OfferedExtrasList, item: OfferedExtraItem) {
  const test = `pick-${list.id}-${item.productId}`;
  const portion = extraPortion(item);
  const marks = extraNutrition(
    { addAllergens: item.addAllergens },
    `${test}-allergens`,
    `${test}-diet`,
  );
  if (portion === "" && marks === nothing) return nothing;
  const portionClass = singlePiece(item) ? "choice-portion single-piece" : "choice-portion";
  return html`<span slot="detail" class="choice-detail"
    >${portion === "" ? nothing : html`<span class=${portionClass}>${portion}</span>`}${marks}</span
  >`;
}

/**
 * An extra that may be taken once is a tile a tap toggles; one that may be taken more often (a
 * `maxQuantity` other than 1) is a full-width row with a stepper, since a tile only toggles. In a
 * list allowing one extra, tapping another tile moves the pick, so its tiles never disable.
 */
export function renderExtraChoices(props: {
  attemptedTotal?: number;
  list: OfferedExtrasList;
  countOf: (productId: string) => number;
  atListMax: boolean;
  onToggle: (productId: string, picked: boolean) => void;
  onCount: (productId: string, count: number) => void;
}): TemplateResult {
  const { list } = props;
  return renderGroup(
    list.name,
    list,
    list.items.map((item) => {
      const count = props.countOf(item.productId);
      const id = `pick-${list.id}-${item.productId}`;
      if (item.maxQuantity === 1) {
        const picked = count >= 1;
        const hint = extraHint(item);
        return html`<wt-choice-tile
          id=${id}
          class=${tileClass(picked, hint !== "")}
          label-weight="medium"
          .label=${item.name}
          .hint=${hint}
          .selected=${picked}
          .disabled=${!picked && props.atListMax && list.maxPicks !== 1}
          @click=${() => props.onToggle(item.productId, !picked)}
          >${extraDetail(list, item)}</wt-choice-tile
        >`;
      }
      const hint = extraHint(item);
      return html`<div id=${id} class=${count > 0 ? "counted-choice chosen" : "counted-choice"}>
        <span class="counted-choice-label">
          <span class="counted-choice-name">${item.name}</span>
          ${extraDetail(list, item)}
        </span>
        ${hint === "" ? nothing : html`<span class="counted-choice-hint">${hint}</span>`}
        <wt-stepper
          .label=${item.name}
          .value=${count}
          .min=${0}
          .max=${props.atListMax ? count : item.maxQuantity}
          .decreaseLabel=${(name: string) => fill(t("action.decrease"), { label: name })}
          .increaseLabel=${(name: string) => fill(t("action.increase"), { label: name })}
          @wt-change=${(event: CustomEvent<{ value: number }>) => {
            event.stopPropagation();
            props.onCount(item.productId, event.detail.value);
          }}
        ></wt-stepper>
      </div>`;
    }),
    props.attemptedTotal !== undefined && props.attemptedTotal < list.minPicks
      ? list.id
      : undefined,
  );
}
