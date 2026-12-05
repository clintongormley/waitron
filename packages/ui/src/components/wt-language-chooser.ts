import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import { stagedLocaleLabels } from "../i18n/language-chooser.js";
import { choiceGroupStyles } from "./choice-group-styles.js";
import { actionChoiceCheck, actionChoiceStyles, type WtRowActions } from "./wt-row-actions.js";
import type { WtSegmentedControl } from "./wt-segmented-control.js";
import "./wt-button.js";
import "./wt-segmented-control.js";
import "./wt-icon.js";

export interface WtLocaleOption {
  code: string;
  label: string;
}

/**
 * The language chooser for an app's top bar. It never changes the language itself: the parent
 * sets `active` and decides what a pick means.
 *
 * The trigger draws the full name (`part="name"`) and the short code (`part="code"`, hidden). An
 * app swaps them at phone width with its own `::part()` rules, because a primitive here may hold no
 * literal breakpoint and a media query cannot read a token.
 *
 * The options are NATIVE `<button role="menuitemradio">` elements as direct children of the
 * `role="menu"` container, so the role and `aria-checked` land on the element a screen reader
 * reaches (a `wt-button` does not forward a role or `aria-checked` to its inner button).
 *
 * `layout="group"` draws the languages as a labelled joined bar instead, for a menu that already
 * holds it; it loads them as soon as it joins the page, and shows only the active language until
 * they arrive. The arrow keys only move focus there, and a pick of the active language is sent
 * too, so the menu's owner, which closes it on `wt-locale-selected`, closes it once on every pick.
 *
 * `look="pill"` draws the menu trigger as a fully rounded outlined pill; the tap box stays at least
 * `--wt-tap-min` tall.
 */
@customElement("wt-language-chooser")
export class WtLanguageChooser extends LitElement {
  static override styles = [
    baseStyles,
    actionChoiceStyles,
    choiceGroupStyles,
    css`
      :host {
        display: inline-block;
      }

      .code {
        display: none;
      }

      wt-row-actions::part(popup) {
        overscroll-behavior: contain;
      }

      .visually-hidden {
        ${visuallyHiddenStyles}
      }

      :host([look="pill"]) [data-test="lang-trigger"] {
        --wt-action-radius: var(--wt-radius-full);
        --wt-button-padding-inline: var(--wt-space-3);
      }

      :host([look="pill"]) [data-test="lang-trigger"] wt-icon {
        width: var(--wt-space-4);
        height: var(--wt-space-4);
      }

      :host([layout="group"]) {
        display: block;
      }

      :host([layout="segmented"]) {
        display: block;
      }

      :host([layout="segmented"]) .choice-group {
        gap: var(--wt-space-1);
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
        padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-4);
        border-block-end: 1px solid var(--wt-color-border);
      }

      :host([layout="segmented"]) .choice-group-label {
        color: var(--wt-color-text);
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      :host([layout="segmented"]) wt-segmented-control::part(button) {
        font-size: var(--wt-font-size-md);
      }
    `,
  ];

  /** The code of the language the page is shown in. */
  @property() active = "";

  /** Menu opens a pop-up. Group and segmented show the choices in a row. */
  @property({ reflect: true }) layout: "menu" | "group" | "segmented" = "menu";

  /** How the menu trigger is drawn; the group layouts ignore it. */
  @property({ reflect: true }) look: "pill" | undefined = undefined;

  @property({ type: Boolean, attribute: "below-only" }) belowOnly = false;

  /** The group's visible name, in `group` and `segmented` layout. */
  @property() label = "";

  @property({ attribute: false }) loadLocales: () => Promise<WtLocaleOption[]> = async () => [
    ...SUPPORTED_LOCALES,
  ];

  /** The languages offered, named by the caller; given, they name the closed trigger and replace
   * `loadLocales`. */
  @property({ attribute: false }) options: readonly WtLocaleOption[] | undefined = undefined;

  @state() private open = false;

  @state() private locales?: WtLocaleOption[];
  @query("wt-row-actions") private actions!: WtRowActions;

  #loading?: Promise<void>;

  #groupLoading = false;

  /**
   * Set by a press while a load is pending; any close clears it, so an outside press or focus, or
   * Escape, stops the menu opening (and taking focus) when the load arrives.
   */
  #openWhenLoaded = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#loadGroup();
  }

  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("layout")) this.#loadGroup();
  }

  #loadGroup(): void {
    if (this.layout === "menu") return;
    if (this.locales !== undefined || this.#groupLoading) return;
    this.#groupLoading = true;
    void this.#load().then(() => {
      this.#groupLoading = false;
    });
  }

  #choose(code: string): void {
    this.dispatchEvent(
      new CustomEvent<{ code: string }>("wt-locale-selected", {
        detail: { code },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#cancelOpening();
    this.open = false;
  }

  #toggle(event: Event): void {
    event.preventDefault();
    if (this.open || this.#openWhenLoaded) {
      this.#cancelOpening();
      this.open = false;
      this.actions.hide();
      return;
    }
    if (this.locales !== undefined) {
      this.#show();
      return;
    }
    this.#openWhenLoaded = true;
    document.addEventListener("pointerdown", this.#onOutsideWhileLoading, true);
    document.addEventListener("focusin", this.#onOutsideWhileLoading);
    if (this.#loading !== undefined) return;
    this.#loading = this.#load().then(() => {
      this.#loading = undefined;
      if (!this.#openWhenLoaded) return;
      this.#cancelOpening();
      if (this.locales !== undefined) this.#show();
    });
  }

  async #load(): Promise<void> {
    try {
      this.locales = this.options === undefined ? await this.loadLocales() : [...this.options];
    } catch {
      // Leaving `locales` unset makes the next open fetch again.
    }
  }

  #show(): void {
    if (this.belowOnly) {
      const trigger = this.#trigger();
      const { bottom, height } = trigger.getBoundingClientRect();
      // A short account panel can scroll the trigger higher before opening its list below.
      if (innerHeight - bottom < 2 * height)
        trigger.scrollIntoView({ behavior: "instant", block: "start", inline: "nearest" });
    }
    this.open = true;
    void this.updateComplete.then(() => {
      if (this.open) this.actions.show();
    });
  }

  #cancelOpening(): void {
    if (!this.#openWhenLoaded) return;
    this.#openWhenLoaded = false;
    document.removeEventListener("pointerdown", this.#onOutsideWhileLoading, true);
    document.removeEventListener("focusin", this.#onOutsideWhileLoading);
  }

  readonly #onOutsideWhileLoading = (event: Event): void => {
    if (!event.composedPath().includes(this)) this.#cancelOpening();
  };

  #onToggle(event: CustomEvent<{ open: boolean }>): void {
    event.stopPropagation();
    this.open = event.detail.open;
  }

  #trigger(): HTMLElement {
    return this.renderRoot.querySelector<HTMLElement>('[data-test="lang-trigger"]')!;
  }

  #onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented || !this.#openWhenLoaded) return;
    event.preventDefault();
    event.stopPropagation();
    this.#cancelOpening();
  }

  #pick(event: Event, code: string): void {
    event.stopPropagation();
    this.open = false;
    this.actions.hide({ restoreFocus: true });
    this.#choose(code);
  }

  #shortCode(code: string): string {
    return stagedLocaleLabels.get(code)?.short ?? code.split("-")[0]!.toUpperCase();
  }

  #label(code: string): string {
    return (
      this.options?.find((l) => l.code === code)?.label ??
      this.locales?.find((l) => l.code === code)?.label ??
      SUPPORTED_LOCALES.find((l) => l.code === code)?.label ??
      stagedLocaleLabels.get(code)?.name ??
      code
    );
  }

  #renderGroup() {
    const choices = this.locales ?? [{ code: this.active, label: this.#label(this.active) }];
    return html`<div class="choice-group">
      <span class="choice-group-label" aria-hidden="true">${this.label}</span>
      <wt-segmented-control
        name="language"
        label=${this.label}
        hide-label
        manual-activation
        reselect
        .value=${this.active}
        .options=${choices.map((l) => ({ value: l.code, label: l.label }))}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          (event.currentTarget as WtSegmentedControl).value = this.active;
          this.#choose(event.detail.value);
        }}
      ></wt-segmented-control>
    </div>`;
  }

  override render() {
    if (this.layout !== "menu") return this.#renderGroup();
    const label = this.#label(this.active);
    // The full name sits inside the code part as visually hidden text, so it is read only while the
    // code is drawn and the drawn code stays in the name (WCAG 2.5.3).
    return html`
      <wt-row-actions
        align="end"
        ?stays-below=${this.belowOnly}
        @wt-row-actions-toggle=${this.#onToggle}
      >
        <wt-button
          slot="opener"
          variant="secondary"
          data-test="lang-trigger"
          exportparts="button: trigger"
          aria-haspopup="menu"
          aria-expanded=${this.open}
          @click=${this.#toggle}
          @keydown=${this.#onKeydown}
        >
          <span class="name" part="name">${label}</span>
          <span class="code" part="code"
            ><span class="code-text">${this.#shortCode(this.active)}</span
            ><span class="visually-hidden"> ${label}</span></span
          >
          <wt-icon name="chevron-down" size="sm"></wt-icon>
        </wt-button>
        ${
          this.open && this.locales
            ? html`<div role="menu" data-menu-options>
                ${this.locales.map(
                  (l) => html`
                    <button
                      type="button"
                      data-row-choice
                      role="menuitemradio"
                      aria-checked=${l.code === this.active}
                      data-test=${`lang-${l.code}`}
                      @click=${(event: Event) => this.#pick(event, l.code)}
                    >
                      ${actionChoiceCheck()}${l.label}
                    </button>
                  `,
                )}
              </div>`
            : nothing
        }
      </wt-row-actions>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-language-chooser": WtLanguageChooser;
  }
}
