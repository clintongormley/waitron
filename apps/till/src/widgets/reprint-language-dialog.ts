import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { languageDisplayName } from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import type { WtDialog } from "@waitron/ui";
import { choiceStackStyles } from "./choice-styles.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { currentLocale, t } from "../i18n/t.js";

export interface ReprintLanguageDetail {
  language: string;
}

/** The heading and the confirming button's words. */
const WORDS = {
  print: ["table.bill_receipt", "refund_ack.print"],
  reprint: ["reprint_language.title", "action.reprint"],
  receipt: ["receipt_language.title", "action.choose"],
} as const;

/**
 * Asks which receipt language a paper prints in: an issued receipt (`print`), a refund slip again
 * (`reprint`), or the receipt of a sale still to be taken (`receipt`). It only reports the choice.
 */
@customElement("till-reprint-language-dialog")
export class TillReprintLanguageDialog extends LitElement {
  static override styles = [baseStyles, choiceStackStyles];

  /** The receipt languages the venue's country offers. */
  @property({ attribute: false }) languages: string[] = [];
  /** The language the question starts on; the first of {@link languages} when it is not one of them. */
  @property() defaultLanguage = "";
  @property() purpose: "print" | "reprint" | "receipt" = "reprint";

  @state() private chosen = "";

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("languages") || changed.has("defaultLanguage")) {
      this.chosen = this.languages.includes(this.defaultLanguage)
        ? this.defaultLanguage
        : (this.languages[0] ?? "");
    }
  }

  override async firstUpdated(): Promise<void> {
    await this.renderRoot.querySelector<WtDialog>("wt-dialog")!.updateComplete;
    this.renderRoot.querySelector<HTMLInputElement>("input:checked")?.focus();
  }

  #confirm(): void {
    this.dispatchEvent(
      new CustomEvent<ReprintLanguageDetail>("reprint-language-confirm", {
        detail: { language: this.chosen },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #cancel(): void {
    this.dispatchEvent(
      new CustomEvent("reprint-language-cancel", { bubbles: true, composed: true }),
    );
  }

  override render() {
    const [title, action] = WORDS[this.purpose];
    const heading = t(title);
    const issued = this.purpose !== "receipt";
    return html`<wt-dialog
      ${trackDialog()}
      .open=${true}
      .heading=${heading}
      @wt-close=${() => this.#cancel()}
    >
      <fieldset class="choice" aria-label=${issued ? nothing : heading}>
        ${issued ? html`<legend>${t("reprint_language.legend")}</legend>` : nothing}
        <div class="options">
          ${this.languages.map(
            (language) =>
              html`<label class="option">
                <input
                  type="radio"
                  name="language"
                  .value=${language}
                  .checked=${this.chosen === language}
                  @change=${(event: Event) => {
                    event.stopPropagation();
                    this.chosen = language;
                  }}
                />
                <span
                  >${languageDisplayName(language, currentLocale(), true, installedContentLanguagePresentation())}</span
                >
              </label>`,
          )}
        </div>
      </fieldset>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          data-reprint-cancel
          variant="secondary"
          @click=${() => this.#cancel()}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button data-reprint-confirm variant="primary" @click=${() => this.#confirm()}>
          ${t(action)}
        </wt-button>
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-reprint-language-dialog": TillReprintLanguageDialog;
  }
}
