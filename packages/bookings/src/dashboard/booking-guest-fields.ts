import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale } from "@waitron/dashboard-kit";
import {
  ALLERGEN_CODES,
  contentLanguageDisplayName,
  isValidEmail,
  type AllergenCode,
} from "@waitron/shared";
import {
  allergenGridStyles,
  baseStyles,
  currentContentLanguages,
  EMPTY_REQUIRED,
  fieldStyles,
  togglePillStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import { ContentLanguageController } from "@waitron/ui/src/content-languages.js";
import { GuestAllergenGrid } from "@waitron/ui/src/guest-allergen-grid.js";
import { t } from "./strings.js";

export interface GuestFieldsValue {
  email: string;
  /** A content language, or "" while none is chosen. */
  language: string;
  /** null: nobody was asked. []: the guest answered none. */
  allergens: AllergenCode[] | null;
}

export type GuestFieldErrors = Partial<Record<keyof GuestFieldsValue, string>>;

/** What the window's own check finds wrong, by field. */
export function guestFieldErrors({ email, language }: GuestFieldsValue): GuestFieldErrors {
  const address = email.trim();
  if (address === "") return {};
  return {
    ...(isValidEmail(address) ? {} : { email: t("payment.email_invalid") }),
    ...(language === "" ? { language: EMPTY_REQUIRED } : {}),
  };
}

const sameAllergens = (a: GuestFieldsValue["allergens"], b: GuestFieldsValue["allergens"]) =>
  JSON.stringify(a) === JSON.stringify(b);

/** A booking's email, guest's language and allergies. The window keeps the value. */
@customElement("booking-guest-fields")
export class BookingGuestFields extends LitElement {
  static override styles = [
    baseStyles,
    fieldStyles,
    togglePillStyles,
    allergenGridStyles,
    css`
      :host {
        display: block;
        max-width: var(--wt-field-max-width);
      }
      .contact {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--wt-space-4);
        margin-block-end: var(--wt-space-4);
      }
      wt-switch,
      .allergen-fieldset {
        margin-block-end: var(--wt-space-4);
      }
    `,
  ];

  @property({ attribute: false }) value: GuestFieldsValue = {
    email: "",
    language: "",
    allergens: null,
  };
  @property({ attribute: false }) errors: GuestFieldErrors = {};
  @property({ type: Boolean, reflect: true }) disabled = false;

  @state() private asked = false;

  readonly #grid = new GuestAllergenGrid(this, currentLocale);
  /** The allergies last given or told of, to tell the window's answer from a new value. */
  #known: GuestFieldsValue["allergens"] = null;
  /** What no chosen allergen stands for: the answer the booking came with, never a new one. */
  #none: [] | null = null;

  constructor() {
    super();
    new ContentLanguageController(this);
  }

  override willUpdate(changed: PropertyValues): void {
    const { allergens } = this.value;
    if (!changed.has("value") || sameAllergens(allergens, this.#known)) return;
    this.#known = allergens;
    this.asked = !!allergens?.length;
    this.#none = allergens?.length === 0 ? [] : null;
  }

  #change(change: Partial<GuestFieldsValue>): void {
    const detail = { ...this.value, ...change };
    this.#known = detail.allergens;
    this.dispatchEvent(
      new CustomEvent("guest-fields-change", { detail, bubbles: true, composed: true }),
    );
  }

  #onText(event: CustomEvent<{ value: string }>, field: "email" | "language"): void {
    event.stopPropagation();
    this.#change({ [field]: event.detail.value });
  }

  #onSwitch(event: CustomEvent<{ checked: boolean }>): void {
    event.stopPropagation();
    this.asked = event.detail.checked;
    if (!this.asked && this.value.allergens?.length) this.#change({ allergens: this.#none });
  }

  #toggle(code: AllergenCode, pressed: boolean): void {
    const chosen = ALLERGEN_CODES.filter((each) =>
      each === code ? pressed : this.value.allergens?.includes(each),
    );
    this.#change({ allergens: chosen.length ? chosen : this.#none });
  }

  #languages() {
    const { languages } = currentContentLanguages();
    const { language } = this.value;
    return [...new Set([...languages, ...(language ? [language] : [])])].map((value) => ({
      value,
      label: contentLanguageDisplayName(value, value),
    }));
  }

  #allergenButtons() {
    const chosen = Object.fromEntries((this.value.allergens ?? []).map((code) => [code, {}]));
    const refused = this.errors.allergens;
    return html`${this.#grid.measure()}
      <fieldset
        class="allergen-fieldset"
        tabindex="-1"
        aria-label=${t("booking.allergies")}
        ?disabled=${this.disabled}
        aria-invalid=${refused ? "true" : "false"}
        aria-describedby=${refused ? "allergens-error" : nothing}
      >
        <div class="allergen-grid" ?data-single-column=${this.#grid.columns === 1}>
          ${this.#grid.choices({ allergens: chosen }, 0, false, (code, pressed) =>
            this.#toggle(code, pressed),
          )}
        </div>
        ${refused ? html`<p class="error" id="allergens-error">${refused}</p>` : nothing}
      </fieldset>`;
  }

  override render() {
    const { email, language } = this.value;
    return html`
      <div class="contact">
        <wt-input
          type="email"
          name="contact-email"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          maxlength="320"
          label=${t("booking.email")}
          .value=${email}
          .error=${this.errors.email ?? ""}
          ?disabled=${this.disabled}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onText(e, "email")}
        ></wt-input>
        <wt-combobox
          name="guest-language"
          label=${t("booking.guest_language")}
          wrap-label
          search="auto"
          searchPlaceholder=${t("booking.combobox_search")}
          noResultsLabel=${t("booking.combobox_no_results")}
          .options=${this.#languages()}
          .value=${language}
          .error=${this.errors.language ?? ""}
          ?required=${email.trim() !== ""}
          ?disabled=${this.disabled}
          @wt-change=${(e: CustomEvent<{ value: string }>) => this.#onText(e, "language")}
        ></wt-combobox>
      </div>
      <wt-switch
        name="allergies"
        label=${t("booking.allergies")}
        .checked=${this.asked}
        ?disabled=${this.disabled}
        @wt-change=${(e: CustomEvent<{ checked: boolean }>) => this.#onSwitch(e)}
      ></wt-switch>
      ${this.asked ? this.#allergenButtons() : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "booking-guest-fields": BookingGuestFields;
  }
  interface HTMLElementEventMap {
    "guest-fields-change": CustomEvent<GuestFieldsValue>;
  }
}
