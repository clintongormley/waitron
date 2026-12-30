import { html, nothing } from "lit";
import { lettersFault, tidyLetters } from "@waitron/shared";
import { EMPTY_REQUIRED } from "@waitron/ui-core/field-styles";
import { sharedTaxIdWord } from "./i18n/shared-tax-id.js";
import "./components/wt-input.js";
import "./components/wt-switch.js";

/** Whether another venue shares the tax ID, and the letters typed for this one, kept while it is off. */
export interface SharedTaxId {
  readonly on: boolean;
  readonly letters: string;
}

/** `""` when invoice numbers can start with what is typed. */
export function lettersError(typed: string, locale: string): string {
  const fault = lettersFault(tidyLetters(typed));
  if (fault === undefined) return "";
  if (fault === "empty") return EMPTY_REQUIRED;
  if (fault === "long") return sharedTaxIdWord(locale, "long");
  return sharedTaxIdWord(locale, "character").replace("{character}", fault.character);
}

/** The host styles `.field`, `.field.with-hint` and `.field-hint`. */
export function sharedTaxIdFields({
  value,
  error,
  locale,
  disabled = false,
  change,
  onLeave,
  onKeydown,
}: {
  value: SharedTaxId;
  error: string;
  locale: string;
  disabled?: boolean;
  change: (next: SharedTaxId) => void;
  onLeave: () => void;
  onKeydown?: (event: KeyboardEvent) => void;
}) {
  const why = value.on ? sharedTaxIdWord(locale, "why") : "";
  return html`<wt-switch
      class=${value.on ? "field with-hint" : "field"}
      data-test="sharedTaxId"
      name="sharedTaxId"
      label=${sharedTaxIdWord(locale, "shared")}
      description=${why}
      .checked=${value.on}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        change({ ...value, on: event.detail.checked });
      }}
    ></wt-switch>
    ${
      value.on
        ? html`<p class="field-hint" aria-hidden="true">${why}</p>
            <wt-input
              class="field"
              data-test="invoiceNumberPrefix"
              name="invoiceNumberPrefix"
              autocomplete="off"
              autocapitalize="characters"
              autocorrect="off"
              spellcheck="false"
              label=${sharedTaxIdWord(locale, "letters")}
              hint=${sharedTaxIdWord(locale, "example")}
              required
              ?disabled=${disabled}
              ?invalid=${error !== ""}
              error=${error}
              .value=${value.letters}
              @keydown=${onKeydown}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                change({ ...value, letters: event.detail.value });
              }}
              @focusout=${onLeave}
            ></wt-input>`
        : nothing
    }`;
}
