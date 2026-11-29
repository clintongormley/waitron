import { html, nothing, type TemplateResult } from "lit";
import type { ComboboxOption } from "@waitron/ui";
import type { InheritedValues } from "@waitron/shared";
import "@waitron/ui/src/components/wt-combobox.js";
import { fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { GuideLink } from "../help-guide.js";
import { vatRateNumber, vatRateText } from "../i18n/domain.js";

export function inheritedOption(valueLabel: string): ComboboxOption {
  return {
    value: "",
    label: fill("inherit.value", { value: valueLabel }),
    valueLabel,
    inherited: true,
  };
}

/** What the product editor hands its VAT fields. */
export interface VatFieldContext {
  /** The parent's values, on a variant's own page; null on a product of its own. */
  inherited: InheritedValues | null;
  takeawayVat: boolean;
  vatRates: readonly string[];
  dineInVatRate: string;
  disabled: boolean;
  takeawayVatRate: string | null;
  error: string;
  help(part: string, key: StringKey, guide?: GuideLink): TemplateResult;
  change(rate: string | null): void;
}

/** On a variant the empty choice is its product's rate (`readTakeawayVatSchedules`,
 * packages/menu/src/takeaway-vat-rates.ts). */
export function renderTakeawayTax(field: VatFieldContext) {
  const parent = field.inherited;
  const rates = field.vatRates.map((rate) => ({ value: rate, label: vatRateText(rate) }));
  return html`<wt-combobox
    name="takeaway-tax"
    label=${t("editor.takeaway_vat")}
    ?required=${!parent}
    search="auto"
    searchPlaceholder=${t("categories.combobox_search")}
    noResultsLabel=${t("categories.combobox_no_results")}
    placeholder=${parent ? "" : t("editor.choose")}
    inherited-suffix=${t("inherit.suffix")}
    .options=${parent ? [inheritedOption(vatRateText(parent.takeawayVatRate)), ...rates] : rates}
    ?disabled=${field.disabled}
    .value=${field.takeawayVatRate ?? ""}
    error=${field.error}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      const value = event.detail.value;
      field.change(parent && value === "" ? null : value);
    }}
  ></wt-combobox>`;
}

export function renderTax(field: VatFieldContext) {
  return html`${
    field.dineInVatRate
      ? html`<p class="dine-in-vat">
          <span data-test="dine-in-vat"
            >${fill("editor.dine_in_vat", { rate: vatRateNumber(field.dineInVatRate) })}</span
          >${field.help(
            t("product.vat"),
            field.takeawayVat ? "help.products.dine_in_vat_takeaway" : "help.products.dine_in_vat",
            "products.vat",
          )}
        </p>`
      : nothing
  }${field.takeawayVat ? renderTakeawayTax(field) : nothing}`;
}
