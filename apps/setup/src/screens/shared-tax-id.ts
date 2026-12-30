import { html, nothing, type TemplateResult } from "lit";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { DEFAULT_SERIES_CODES, prefixOf, seriesCodesFor, type SeriesCodes } from "@waitron/shared";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import { format, t } from "../i18n/t.js";

/** Whether another venue shares the tax ID, and the letters typed for this one, kept while it is off. */
export interface SharedTaxId {
  readonly on: boolean;
  readonly letters: string;
}

type HeldCodes = Partial<SeriesCodes> | undefined;

const allCodes = (held: HeldCodes): SeriesCodes => ({
  seriesCode: held?.seriesCode ?? DEFAULT_SERIES_CODES.seriesCode,
  fullSeriesCode: held?.fullSeriesCode ?? DEFAULT_SERIES_CODES.fullSeriesCode,
  correctiveSeriesCode: held?.correctiveSeriesCode ?? DEFAULT_SERIES_CODES.correctiveSeriesCode,
  fullCorrectiveSeriesCode:
    held?.fullCorrectiveSeriesCode ?? DEFAULT_SERIES_CODES.fullCorrectiveSeriesCode,
});

export const heldLetters = (held: HeldCodes): string => prefixOf(allCodes(held));

export function sharedTaxIdFrom(held: HeldCodes): SharedTaxId {
  const letters = heldLetters(held);
  return { on: letters !== "", letters };
}

/** Off, codes without a prefix stay as they came, such as an import's own. */
export function seriesCodesToSend(held: HeldCodes, { on, letters }: SharedTaxId): SeriesCodes {
  if (on) return seriesCodesFor(tidyLetters(letters));
  return heldLetters(held) === "" ? allCodes(held) : seriesCodesFor("");
}

/** Leaves out letters such as "ß", whose capital is made of others. */
export const tidyLetters = (letters: string): string =>
  letters
    .normalize("NFC")
    .replace(/\s+/g, "")
    .replace(/[a-z\u00e0-\u00f6\u00f8-\u00ff]/g, (letter) => letter.toUpperCase());

/** `""` when the letters can be used. */
export function lettersError(typed: string): string {
  const letters = tidyLetters(typed);
  if (letters === "") return EMPTY_REQUIRED;
  const character = [...letters].find((each) => !/^[A-Z0-9]$/.test(each));
  if (character !== undefined) return format("venue.error.invoice_prefix_character", { character });
  return letters.length > 6 ? t("venue.error.invoice_prefix_long") : "";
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
