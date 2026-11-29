import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { currentContentLanguages, formatDecimalInput } from "@waitron/ui";
import { decimal, formatMoney, toScale } from "@waitron/shared";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { choiceRule, type ChoiceRuleSource } from "../state/choice-rule.js";
import { quantityPlaces } from "../state/order-line.js";
import { extraNutrition } from "./diet-badges.js";
import type { OfferedExtraItem, OfferedExtrasList, OfferedOptionsList } from "../api/client.js";

/**
 * One group of a dish's choices: its heading and its tiles. Render helpers rather than a custom
 * element, so the tiles sit in the picker's own shadow root, where its tests find them; the picker
 * owns what is chosen and re-checks every rule in its handlers, since a click on a disabled tile's
 * host still arrives.
 */

export const dishChoiceGroupStyles = css`
  .choice-heading {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--wt-space-2);
    padding: var(--wt-space-4) var(--wt-space-4) var(--wt-space-2);
  }

  .choice-heading-name {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .choice-heading-rule {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }

  .choice-tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
    padding-inline: var(--wt-space-3);
  }

  /* A name wraps only at its spaces: a word is cut only when it is wider than the whole line, and
     then at the line's end rather than past the tile's edge. The containment lets the name's column
     narrow below its longest word, so a too-wide word cannot push the price out of the tile. */
  .choice-tiles wt-choice-tile::part(label) {
    overflow-wrap: break-word;
    contain: inline-size;
  }

  .choice-tiles wt-choice-tile::part(hint) {
    white-space: nowrap;
  }

  /* As the frame draws it, only a chosen tile carries a check, so an unchosen tile's price sits at
     its end. */
  .choice-tiles wt-choice-tile:not(.chosen)::part(check) {
    display: none;
  }

  .choice-detail {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1) var(--wt-space-2);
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

  .counted-choice-label {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-inline-size: 0;
  }

  .counted-choice-name {
    font-weight: var(--wt-font-weight-bold);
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
    font-size: var(--wt-font-size-md);
    white-space: nowrap;
  }
`;

function renderGroup(name: string, source: ChoiceRuleSource, choices: unknown): TemplateResult {
  const rule = choiceRule(source);
  return html`<div class="choice-group" role="group" aria-label=${`${name}, ${rule}`}>
    <div class="choice-heading" aria-hidden="true">
      <span class="choice-heading-name">${name}</span>
      <span class="choice-heading-rule">${rule}</span>
    </div>
    <div class="choice-tiles">${choices}</div>
  </div>`;
}

export interface VariantChoice {
  id: string;
  name: string;
  unitPrice: string;
  available: boolean;
}

/** A size shows its full price, never "+€…": it replaces the dish's price rather than adding to it. */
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
          .hint=${formatMoney(variant.unitPrice, currentLocale())}
          class=${props.selectedId === variant.id ? "chosen" : ""}
          .selected=${props.selectedId === variant.id}
          .disabled=${!variant.available}
          @click=${() => props.onPick(variant.id)}
        ></wt-choice-tile>`,
    ),
  );
}

export function renderOptionChoices(props: {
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
              class=${props.selectedId === label.id ? "chosen" : ""}
              .label=${label.name}
              .selected=${props.selectedId === label.id}
              @click=${() => props.onPick(label.id)}
            ></wt-choice-tile>`,
        ),
  );
}

/** The amount one pick supplies, such as "1 ea", or "" for an extra that names none. */
function extraPortion(item: OfferedExtraItem): string {
  if (item.portion === undefined || item.unit === undefined) return "";
  const places = Math.max(item.unit.precision, quantityPlaces(item.portion));
  const amount = formatDecimalInput(toScale(decimal(item.portion), places), currentLocale());
  const unit = unitPresentation(item.unit, currentLocale(), currentContentLanguages()).abbreviation;
  return `${amount}${unit ? ` ${unit}` : ""}`;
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
  return html`<span slot="detail" class="choice-detail"
    >${portion === "" ? nothing : html`<span class="choice-portion">${portion}</span>`}${marks}</span
  >`;
}

/**
 * An extra that may be taken once is a tile a tap toggles; one that may be taken more often (a
 * `maxQuantity` other than 1) is a full-width row with a stepper, since a tile only toggles. In a
 * list allowing one extra, tapping another tile moves the pick, so its tiles never disable.
 */
export function renderExtraChoices(props: {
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
        return html`<wt-choice-tile
          id=${id}
          class=${picked ? "chosen" : ""}
          .label=${item.name}
          .hint=${extraHint(item)}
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
  );
}
