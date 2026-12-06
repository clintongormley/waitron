import { html, nothing } from "lit";
import type { ComboboxOption } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import type { TillProduct } from "../api/menu-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { extraGross } from "../state/order-line.js";
import type { OrderLine, SelectedExtra } from "../state/working-order.js";
import { lineProductName, soldByTheUnit, unitName } from "./product-name.js";
import { amountEntry } from "./till-amount-entry.js";
import { countOf, decreaseLabel, increaseLabel, textOf } from "./count-row.js";

type FieldChange = (event: CustomEvent<{ value: string }>) => void;

interface PickerQuantity {
  product: TillProduct;
  inline: boolean;
  value: string;
  padValue: string;
  error: string;
  needsMinimum: boolean;
  counts: boolean;
  onChange: (event: CustomEvent, value: string) => void;
  onEnter: () => void;
}

export function renderPickerQuantity({
  product,
  inline,
  value,
  padValue,
  error,
  needsMinimum,
  counts,
  onChange,
  onEnter,
}: PickerQuantity) {
  const change = (event: CustomEvent<{ value: string }>) => onChange(event, event.detail.value);
  const minimum = needsMinimum
    ? html`<div class="min-quantity-action"><slot name="min-quantity-action"></slot></div>`
    : nothing;
  if (!soldByTheUnit(product)) {
    const entry = amountEntry({
      name: "quantity",
      label: inline ? lineProductName(product) : t("line.amount"),
      unit: unitName(product),
      value,
      padValue,
      required: true,
      compact: true,
      error,
      change,
      enter: onEnter,
    });
    return html`${entry.field}${entry.pad}${minimum}`;
  }
  if (counts)
    return html`<wt-count-row
        name="quantity"
        required
        label=${t("table.split_quantity")}
        .requiredLabel=${t("form.required")}
        .min=${1}
        .max=${null}
        .value=${countOf(value)}
        .error=${error}
        .decreaseLabel=${decreaseLabel}
        .increaseLabel=${increaseLabel}
        @wt-count-change=${(event: CustomEvent<{ value: number | null }>) =>
          onChange(event, textOf(event.detail.value))}
      ></wt-count-row
      >${minimum}`;
  return html`<wt-input
      name="quantity"
      label=${t("table.split_quantity")}
      required
      decimal-locale=${currentLocale()}
      .value=${value}
      .error=${error}
      @wt-change=${change}
    ></wt-input
    >${minimum}`;
}

export function renderPickerCourse(
  placeholder: string,
  options: ComboboxOption[],
  value: string,
  onChange: FieldChange,
) {
  return html`<wt-combobox
    ?preserve-order=${true /* Preserve configured course position. */}
    name="course"
    label=${t("table.course_label")}
    placeholder=${placeholder}
    inherited-suffix=${t("inherit.suffix")}
    search="auto"
    searchPlaceholder=${t("form.combobox_search")}
    noResultsLabel=${t("form.combobox_no_results")}
    .options=${options}
    .value=${value}
    @wt-change=${onChange}
  ></wt-combobox>`;
}

export function renderStaleExtras(stale: readonly SelectedExtra[]) {
  return stale.map(
    (extra) =>
      html`<p class="refusal" role="alert">${extra.name}: ${t("modifier.selection_changed")}</p>`,
  );
}

export function renderRetainedExtras(
  extras: OrderLine["notOfferedExtras"],
  previewLine: OrderLine,
  invalidQuantity: boolean,
) {
  const locale = currentLocale();
  return extras?.length
    ? html`<dl class="retained-extras">
        ${extras.map(
          (extra) =>
            html`<div>
              <dt>${extra.name}</dt>
              <dd>
                ${invalidQuantity ? "—" : formatMoney(extraGross(previewLine, extra), locale)}
              </dd>
            </div>`,
        )}
      </dl>`
    : nothing;
}

export function renderAllergenRemoval(
  removedDefaults: readonly string[],
  dish: string,
  onContinue: (event: Event) => void,
  onCancel: (event: Event) => void,
) {
  return html`<div
    class="allergen-removal"
    role="group"
    aria-label=${t("modifier.remove_extras_question")}
  >
    <p>${t("modifier.remove_extras_question")}</p>
    <ul>
      ${removedDefaults.map((name) => html`<li>${name}</li>`)}
    </ul>
    <div class="allergen-removal-actions">
      <wt-button class="remove-extras" variant="primary" @click=${onContinue}
        >${t("modifier.remove_extras_continue")}</wt-button
      >
      <wt-button class="cancel-removal" variant="secondary" @click=${onCancel}
        >${fill(t("modifier.remove_extras_dont_add"), { dish })}</wt-button
      >
    </div>
  </div>`;
}
