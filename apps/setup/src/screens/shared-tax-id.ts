import { html, nothing, type TemplateResult } from "lit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import {
  lettersFault,
  prefixOf,
  seriesCodesWith,
  tidyLetters,
  type SeriesCodes,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import { format, t } from "../i18n/t.js";

/** Whether another venue shares the tax ID, and the letters typed for this one, kept while it is off. */
export interface SharedTaxId {
  readonly on: boolean;
  readonly letters: string;
}

export { tidyLetters };

type HeldCodes = Parameters<typeof prefixOf>[0];

export function sharedTaxIdFrom(held: HeldCodes): SharedTaxId {
  const letters = prefixOf(held);
  return { on: letters !== "", letters };
}

/** Off, codes without a prefix stay as they came, such as an import's own. */
export const seriesCodesToSend = (held: HeldCodes, { on, letters }: SharedTaxId): SeriesCodes =>
  seriesCodesWith(held, on ? letters : "");

/** `""` when the letters can be used. */
export function lettersError(typed: string): string {
  const fault = lettersFault(tidyLetters(typed));
  if (fault === undefined) return "";
  if (fault === "empty") return EMPTY_REQUIRED;
  if (fault === "long") return t("venue.error.invoice_prefix_long");
  return format("venue.error.invoice_prefix_character", fault);
}

export function sharedTaxIdFields(
  value: SharedTaxId,
  error: string,
  change: (next: SharedTaxId) => void,
  onLeave: () => void,
  onKeydown: (event: KeyboardEvent) => void,
): TemplateResult {
  const reason = value.on ? t("venue.hint.shared_tax_id") : "";
  return html`<wt-switch
      class=${value.on ? "field with-hint" : "field"}
      data-test="sharedTaxId"
      name="sharedTaxId"
      label=${t("venue.label.shared_tax_id")}
      description=${reason}
      .checked=${value.on}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        event.stopPropagation();
        change({ ...value, on: event.detail.checked });
      }}
    ></wt-switch>
    ${
      value.on
        ? html`<p class="field-hint" aria-hidden="true">${reason}</p>
            <wt-input
              class="field"
              data-test="invoiceNumberPrefix"
              name="invoiceNumberPrefix"
              autocomplete="off"
              autocapitalize="characters"
              autocorrect="off"
              spellcheck="false"
              label=${t("venue.label.invoice_prefix")}
              hint=${t("venue.hint.invoice_prefix")}
              required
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
