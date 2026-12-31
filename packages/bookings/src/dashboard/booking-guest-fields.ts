import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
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
  /** Allergies is switched on and no allergen is chosen yet. */
  noneChosen?: true;
}

export type GuestFieldErrors = Partial<Record<"email" | "language" | "allergens", string>>;

/** What the window's own check finds wrong, by field. */
export function guestFieldErrors(value: GuestFieldsValue): GuestFieldErrors {
  const address = value.email.trim();
  return {
    ...(address && !isValidEmail(address) && { email: t("payment.email_invalid") }),
    ...(address && value.language === "" && { language: EMPTY_REQUIRED }),
    ...(value.noneChosen && { allergens: EMPTY_REQUIRED }),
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
      /* Not the switch's own invalid: focusFirstInvalid would stop there, before the buttons. */
      wt-switch[data-refused]::part(label) {
        color: var(--wt-color-danger);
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
    this.#none = allergens?.length === 0 ? [] : null;
  }

  get #asked(): boolean {
    return !!this.value.noneChosen || !!this.value.allergens?.length;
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
    this.#choose([], event.detail.checked);
  }

  #toggle(code: AllergenCode, pressed: boolean): void {
    const chosen = ALLERGEN_CODES.filter((each) =>
      each === code ? pressed : this.value.allergens?.includes(each),
    );
    this.#choose(chosen, true);
  }

  #choose(chosen: AllergenCode[], asked: boolean): void {
    this.#change({
      allergens: chosen.length ? chosen : this.#none,
      noneChosen: asked && chosen.length === 0 ? true : undefined,
    });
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
    const message = refused === EMPTY_REQUIRED ? undefined : refused;
    return html`${this.#grid.measure()}
      <fieldset
        class="allergen-fieldset"
        tabindex="-1"
        aria-label=${t("booking.allergies")}
        ?disabled=${this.disabled}
        aria-invalid=${refused ? "true" : "false"}
        aria-describedby=${message ? "allergens-error" : nothing}
      >
        <div class="allergen-grid" ?data-single-column=${this.#grid.columns === 1}>
          ${this.#grid.choices({ allergens: chosen }, 0, false, (code, pressed) =>
            this.#toggle(code, pressed),
          )}
        </div>
        ${message ? html`<p class="error" id="allergens-error">${message}</p>` : nothing}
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
        ?data-refused=${this.#asked && !!this.errors.allergens}
        label=${t("booking.allergies")}
        .checked=${this.#asked}
        ?required=${this.#asked}
        ?disabled=${this.disabled}
        @wt-change=${(e: CustomEvent<{ checked: boolean }>) => this.#onSwitch(e)}
      ></wt-switch>
      ${this.#asked ? this.#allergenButtons() : nothing}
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
