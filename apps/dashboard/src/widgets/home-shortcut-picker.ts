import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  EMPTY_REQUIRED,
  focusFirstInvalid,
  draftScopeFor,
  saveActionState,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { t } from "../i18n/t.js";

export interface ShortcutOption {
  value: string;
  label: string;
}

const sorted = (ids: readonly string[]) => [...ids].sort();

/**
 * Picks products and sections to add as Device Home Page shortcuts. A host may put
 * its own Cancel in the `cancel` slot, which lands beside Add.
 */
@customElement("dashboard-home-shortcut-picker")
export class HomeShortcutPicker extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      wt-combobox {
        display: block;
        margin-bottom: var(--wt-space-3);
      }
    `,
  ];

  /** What can still be added: reached by the menu and not already a shortcut. */
  @property({ attribute: false }) options: ShortcutOption[] = [];
  /** In the order chosen. */
  @state() private chosen: readonly string[] = [];
  @state() private attempted = false;
  /** What the scope last committed; kept through a disconnect so a choice made before it counts. */
  #saved: string[] = [];
  #scope?: DraftScope<string[]>;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  /** The chosen shortcuts were all added: the form is unchanged again. */
  commitAdded(): void {
    this.attempted = false;
    this.#saved = sorted(this.chosen);
    this.#scope?.commit(this.#saved);
  }

  override willUpdate(): void {
    if (this.isConnected && !this.#scope) {
      this.#scope = draftScopeFor<string[]>(this, {
        id: this,
        current: () => sorted(this.chosen),
        snapshot: (value) => [...value],
        equal: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
        restore: (value) => {
          this.attempted = false;
          this.chosen = [...value];
        },
      }).scope;
      this.#scope.commit(this.#saved);
    }
  }

  #offered(): string[] {
    const offered = new Set(this.options.map(({ value }) => value));
    return this.chosen.filter((id) => offered.has(id));
  }

  #confirm(event: Event): void {
    event.stopPropagation();
    if (saveActionState(this.#scope).unchanged) return;
    const values = this.#offered();
    if (values.length === 0) {
      this.attempted = true;
      void this.updateComplete.then(() => focusFirstInvalid(this.renderRoot));
      return;
    }
    this.dispatchEvent(
      new CustomEvent("wt-shortcuts-add", {
        detail: { values },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const addAction = saveActionState(this.#scope);
    const values = this.#offered();
    const missing = this.attempted && !values.length;
    return html`<wt-combobox
        multiple
        required
        name="shortcuts"
        label=${t("home.picker_shortcuts")}
        search="auto"
        searchPlaceholder=${t("categories.combobox_search")}
        noResultsLabel=${t("categories.combobox_no_results")}
        placeholder=${t("home.choose_shortcuts")}
        .options=${this.options}
        .values=${values}
        error=${missing ? EMPTY_REQUIRED : ""}
        @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
          event.stopPropagation();
          this.chosen = [...event.detail.values];
          this.#scope?.changed();
        }}
      ></wt-combobox>
      <wt-form-actions>
        <slot name="cancel" slot="cancel"></slot>
        <wt-button
          variant=${addAction.variant}
          data-test="add"
          .disabled=${addAction.unchanged || missing}
          @click=${(event: Event) => this.#confirm(event)}
          >${t("action.add")}</wt-button
        >
      </wt-form-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-home-shortcut-picker": HomeShortcutPicker;
  }
}
