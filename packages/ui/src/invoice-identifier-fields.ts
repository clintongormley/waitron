import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { ComboboxOption } from "./components/wt-combobox.js";
import "./components/wt-combobox.js";
import "./components/wt-input.js";

const TYPES = [
  "tax-number",
  "vat-number",
  "passport",
  "residence-country-id",
  "residence-certificate",
  "other-document",
] as const;
type IdentifierType = (typeof TYPES)[number];
type Field = "taxId" | "identifierType" | "identifierCountryCode";

export function invoiceIdentifierFields({
  values,
  numberLabel,
  typeLabel,
  countryLabel,
  numberHint = "",
  documentLabel,
  countryOptions,
  error,
  change,
  numberKeydown,
}: {
  values: { taxId: string; identifierType: IdentifierType; identifierCountryCode: string };
  numberLabel: string;
  typeLabel: string;
  countryLabel: string;
  numberHint?: string;
  documentLabel: (type: IdentifierType) => string;
  countryOptions: () => readonly ComboboxOption[];
  error: (field: Field) => string;
  change: (field: Field, event: CustomEvent<{ value: string }>) => void;
  numberKeydown?: (event: KeyboardEvent) => void;
}) {
  return html`<wt-input
      name="taxId"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      required
      autocomplete="off"
      .label=${numberLabel}
      .hint=${numberHint}
      .value=${live(values.taxId)}
      .error=${error("taxId")}
      @wt-change=${(event: CustomEvent<{ value: string }>) => change("taxId", event)}
      @keydown=${numberKeydown}
    ></wt-input>
    <wt-combobox
      name="identifierType"
      search="never"
      required
      .label=${typeLabel}
      .value=${values.identifierType}
      .options=${TYPES.map((value) => ({ value, label: documentLabel(value) }))}
      .error=${error("identifierType")}
      @wt-change=${(event: CustomEvent<{ value: string }>) => change("identifierType", event)}
    ></wt-combobox>
    ${
      values.identifierType === "tax-number"
        ? nothing
        : html`<wt-combobox
            name="identifierCountryCode"
            required
            .label=${countryLabel}
            .value=${values.identifierCountryCode}
            .options=${countryOptions()}
            .error=${error("identifierCountryCode")}
            @wt-change=${(event: CustomEvent<{ value: string }>) =>
              change("identifierCountryCode", event)}
          ></wt-combobox>`
    }`;
}
