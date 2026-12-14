import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { languageDisplayName } from "@waitron/shared";
import { html, nothing } from "lit";
import { currentLocale, t } from "../i18n/t.js";

/** The stored language while the venue still offers it. One no longer offered is filed in the
 * venue's (`saleLanguageFor`, apps/server/src/venue-locale.ts), so the till shows that instead. */
export function offeredReceiptLanguage(
  stored: string | undefined,
  offered: readonly string[],
): string | undefined {
  return stored !== undefined && offered.includes(stored) ? stored : undefined;
}

/** The language a receipt prints in: the chosen or stored one, else the venue's, listed first. */
export function shownReceiptLanguage(
  chosen: string | undefined,
  offered: readonly string[],
): string {
  return offeredReceiptLanguage(chosen, offered) ?? offered[0] ?? "";
}

/** "Receipt: Catalan", in the screen's language. */
export function receiptLanguageLabel(language: string): string {
  const name = receiptLanguageName(language, true);
  return t("receipt_language.button").replace("{language}", () => name);
}

/** The button choosing the receipt's language, shown while the venue offers more than one; a press
 * asks `host`'s screen to choose. */
export function receiptLanguageButton(
  host: HTMLElement,
  offered: readonly string[],
  language: string,
  disabled: boolean,
) {
  if (offered.length < 2) return nothing;
  return html`<wt-button
    class="receipt-language"
    data-receipt-language
    variant="secondary"
    ?disabled=${disabled}
    @click=${(event: Event) => {
      event.stopPropagation();
      host.dispatchEvent(
        new CustomEvent("choose-receipt-language", { bubbles: true, composed: true }),
      );
    }}
    >${receiptLanguageLabel(language)}</wt-button
  >`;
}

/** The language's name in the screen's language; inside a sentence unless `standalone`. */
export function receiptLanguageName(language: string, standalone: boolean): string {
  return languageDisplayName(
    language,
    currentLocale(),
    standalone,
    installedContentLanguagePresentation(),
  );
}
