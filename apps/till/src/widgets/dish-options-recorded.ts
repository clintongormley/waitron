import { css, html, nothing } from "lit";
import { formatDecimalInput } from "@waitron/ui";
import type { LineNutrition } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { allergenLabel } from "../i18n/allergen-names.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { offeredListsOf, quantityLabel } from "../state/order-line.js";
import type { LineSelection } from "../state/working-order.js";
import { dietLabel } from "./nutrition-icons.js";
import { soldByTheUnit } from "./product-name.js";

/** What a row that can no longer change and the panel's declarations draw: a group's heading over
 * its answers as plain text, at the insets the panel's headings and tiles use. */
export const dishOptionsRecordedStyles = css`
  .recorded-line,
  .recorded-line dd,
  .dish-facts h3,
  .dish-facts p {
    margin: 0;
  }

  .recorded-line > :first-child .choice-heading {
    padding-block-start: var(--wt-space-3);
  }

  /* Where a tile's name starts: the tiles' side padding, then the tile's own. */
  .recorded-value,
  .dish-facts.recorded .dish-facts-text,
  .dish-facts.recorded .dish-facts-chips {
    padding-inline: calc(var(--wt-space-3) + var(--wt-space-4) - var(--wt-field-line-width));
    overflow-wrap: break-word;
  }

  .recorded-note {
    white-space: pre-line;
  }

  .recorded-tools::slotted(*) {
    margin: var(--wt-space-3) var(--wt-space-3) 0;
  }

  .dish-facts {
    padding-block-end: var(--wt-space-4);
  }

  .dish-facts h3 {
    font-size: inherit;
  }

  .dish-facts-text,
  .dish-facts-chips {
    padding-inline: var(--wt-space-4);
  }

  .dish-facts > .dish-facts-text:first-child {
    padding-block-start: var(--wt-space-4);
  }

  .dish-facts > :not(.choice-heading) + .dish-facts-text {
    padding-block-start: var(--wt-space-2);
  }

  .dish-facts-chips {
    font-size: var(--wt-font-size-sm);
  }
`;

function staffName(names: Record<string, string>): string {
  return Object.values(names)[0] ?? "";
}

function group(heading: string, values: readonly string[], valueClass = "recorded-value") {
  return html`<div class="recorded-group">
    <dt class="choice-heading"><span class="choice-heading-name">${heading}</span></dt>
    ${values.map((value) => html`<dd class=${valueClass}>${value}</dd>`)}
  </div>`;
}

/** A single pick reads as its name, as a tile shows it; only a larger count is drawn. */
function pickText(extra: { name: string; quantity: number }): string {
  return extra.quantity === 1 ? extra.name : `${extra.name} ×${extra.quantity}`;
}

/** The row's count, then each answered group in the menu's order, then its note; answers to a list
 * the dish no longer offers follow the offered ones. */
export function renderRecordedGroups(
  product: TillProduct,
  quantity: string,
  selection: LineSelection | undefined,
) {
  const amount = soldByTheUnit(product)
    ? formatDecimalInput(quantity, currentLocale())
    : quantityLabel({ product, quantity });
  const snapshots = selection?.optionSnapshots;
  const answers = selection?.options ?? [];
  const extras = selection?.extras ?? [];
  const offered = offeredListsOf(product);
  const groups = offered.flatMap((list) => {
    if (list.kind === "extras") {
      const picks = extras.filter((extra) => extra.listId === list.id);
      return picks.length === 0 ? [] : [group(list.name, picks.map(pickText))];
    }
    const snapshot = snapshots?.find((answer) => answer.listId === list.id);
    const label =
      snapshot !== undefined
        ? staffName(snapshot.labelName)
        : list.labels.find(
            (candidate) =>
              candidate.id === answers.find((answer) => answer.listId === list.id)?.labelId,
          )?.name;
    const heading = snapshot === undefined ? "" : staffName(snapshot.listName);
    return label === undefined ? [] : [group(heading || list.name, [label])];
  });
  const known = new Set(offered.map((list) => list.id));
  const unlisted = (snapshots ?? [])
    .filter((answer) => answer.listId === undefined || !known.has(answer.listId))
    .map((answer) => group(staffName(answer.listName), [staffName(answer.labelName)]));
  const loose = extras.filter((extra) => !known.has(extra.listId)).map(pickText);
  return html`<dl class="recorded-line">
      ${group(t("table.split_quantity"), [amount])}${groups}${unlisted}
      ${loose.map((value) => html`<dd class="recorded-value">${value}</dd>`)}
      ${selection?.note ? group(t("line.note.button"), [selection.note], "recorded-value recorded-note") : nothing}
    </dl>
    <slot class="recorded-tools" name="line-details"></slot>`;
}

/** The declarations as the panel draws them: a group heading over one line of the tiles'
 * pills, or, for a dish nobody has reviewed, only the line saying so. */
export function renderPanelNutrition(
  nutrition: LineNutrition | null | undefined,
  recordedWhenSent: boolean,
  {
    recorded = false,
    unreviewedExtras = [],
  }: { recorded?: boolean; unreviewedExtras?: readonly string[] } = {},
) {
  const facts = recorded ? "dish-facts recorded" : "dish-facts";
  if (nutrition == null)
    return recordedWhenSent
      ? html`<section class=${facts} data-line-nutrition>
          <p class="dish-facts-text">${t("allergens.sent_not_recorded")}</p>
        </section>`
      : nothing;
  const locale = currentLocale();
  const allergens = nutrition.allergens;
  const labels = nutritionDietLabels(undefined, nutrition.dietaryDeclarations);
  const heading = (text: string) =>
    html`<h3 class="choice-heading"><span class="choice-heading-name">${text}</span></h3>`;
  const chips = (names: readonly string[]) =>
    html`<p class="extra-allergens dish-facts-chips">
      ${names.map((name) => html`<span class="allergen-chip">${name}</span>`)}
    </p>`;
  return html`<section class=${facts} data-line-nutrition>
    ${
      allergens === null
        ? html`<p class="dish-facts-text">${t("product_info.not_reviewed")}</p>`
        : html`${heading(t("allergens.contains"))}${
            Object.keys(allergens).length === 0
              ? html`<p class="dish-facts-text">${t("allergens.as_served_none")}</p>`
              : chips(
                  Object.keys(allergens)
                    .sort()
                    .map((code) => allergenLabel(code, allergens[code]!, locale)),
                )
          }${
            unreviewedExtras.length === 0
              ? nothing
              : html`<p class="dish-facts-text" data-extras-not-reviewed>
                  ${fill(t("allergens.extras_not_reviewed"), {
                    extras: new Intl.ListFormat(locale, { type: "conjunction" }).format(
                      unreviewedExtras,
                    ),
                  })}
                </p>`
          }`
    }
    ${labels.length === 0 ? nothing : html`${heading(t("product_info.dietary"))}${chips(labels.map(dietLabel))}`}
    ${recordedWhenSent ? html`<p class="dish-facts-text">${t("allergens.recorded_when_sent")}</p>` : nothing}
  </section>`;
}
