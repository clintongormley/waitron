import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  formMessage,
  formMessageStyles,
  saveActionState,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-textarea.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";

export interface SaveKitchenNoteDetail {
  scopeKey: string;
  revision: number;
  visit: number;
  note: string | null;
}

const normalise = (value: string | null): string | null =>
  // eslint-disable-next-line no-control-regex -- compare saved instructions without control bytes
  value?.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim() || null;

@customElement("till-order-kitchen-note")
export class TillOrderKitchenNote extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .heading {
        display: flex;
        min-width: 0;
        margin-block: var(--wt-space-2);
      }
      .heading wt-button {
        min-width: 0;
        max-width: 100%;
      }
      .heading wt-button::part(button) {
        white-space: normal;
        text-align: start;
        overflow-wrap: anywhere;
      }
      :host([data-empty-table-note]) {
        display: contents;
      }
      .table-note {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: start;
        gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        width: 100%;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 0;
        border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
      }
      .table-note:not(:disabled) {
        cursor: pointer;
      }
      .table-note:not(:disabled):is(:hover, :active) {
        background: var(--wt-color-field-fill);
      }
      .table-note svg,
      .table-note wt-icon,
      .note-label {
        color: var(--wt-color-text-muted);
      }
      .table-note svg {
        width: var(--wt-space-5);
      }
      .table-note wt-icon {
        align-self: center;
      }
      .note-label {
        display: block;
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .note-value {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        overflow: hidden;
        overflow-wrap: anywhere;
        font-size: calc((var(--wt-font-size-md) + var(--wt-menu-row-label-size)) / 2);
        line-height: 1.3;
      }
      .table-fields {
        margin: var(--wt-space-4);
        width: var(--wt-form-max-width);
        max-width: calc(100% - 2 * var(--wt-space-4));
      }
      .table-fields wt-textarea::part(field) {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      .table-fields wt-textarea:not([invalid]):focus-within::part(field) {
        border: var(--wt-field-line-width-active) solid var(--wt-color-primary);
        box-shadow: none;
      }
      .table-fields wt-textarea::part(control) {
        min-height: calc(var(--wt-tap-min) * 3 + var(--wt-space-4));
        padding: var(--wt-space-3);
        resize: none;
      }
      .note-field-label {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      .note-guidance {
        margin: var(--wt-space-2) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .table-foot [data-save] {
        margin-inline-start: auto;
      }
      .table-foot [data-save]::part(button) {
        min-width: calc(var(--wt-tap-min) * 3 + var(--wt-space-2));
      }
      .table-foot [data-clear] {
        --wt-action-text: var(--wt-color-danger);
      }
      .table-foot .form-message {
        padding-inline: var(--wt-space-4);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
    `,
  ];
  @property() tableLabel = "";
  @property() billLabel = "";
  @property({ attribute: false }) panelInset = 0;
  @property({ attribute: false }) readPanelInset?: () => number;
  @property({ attribute: false }) focusMenu?: () => void;
  @property() scopeKey = "";
  @property() note: string | null = null;
  @property({ type: Number }) revision = 0;
  @property({ type: Number }) visit = 0;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) hideHeading = false;
  @property() refusal = "";
  @property() fieldRefusal = "";
  @state() private editing = false;
  @state() private draft = "";
  @state() private attempted = false;
  @state() private pending: SaveKitchenNoteDetail | null = null;
  #opening?: { scopeKey: string; visit: number };
  #baseline: string | null = null;
  #scope?: DraftScope<string | null>;
  #leave?: LeaveCoordinator;
  #focusHeading = false;
  #openedFromMenu = false;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    this.pending === null &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override willUpdate(changed: PropertyValues<this>): void {
    if (!this.editing) return;
    if (this.#opening?.scopeKey !== this.scopeKey || this.#opening.visit !== this.visit) {
      this.#close();
      return;
    }
    if (!this.#scope) this.#track();
    if (changed.has("note") || changed.has("revision")) {
      const saved = normalise(this.note);
      if (this.pending !== null && this.pending.note === saved) {
        this.#close();
        return;
      }
      if (normalise(this.draft) === this.#baseline) this.draft = saved ?? "";
      this.#baseline = saved;
      this.#scope!.commit(saved);
    }
    if ((changed.has("refusal") && this.refusal) || (changed.has("busy") && !this.busy))
      this.pending = null;
  }

  override updated(): void {
    this.toggleAttribute(
      "data-empty-table-note",
      (this.tableLabel !== "" || this.billLabel !== "") && this.note === null,
    );
    this.toggleAttribute("data-order-panel", this.tableLabel !== "" && this.editing);
    if (this.#focusHeading) {
      this.#focusHeading = false;
      const heading = this.renderRoot.querySelector<HTMLElement>("[data-edit]");
      if (this.#openedFromMenu || heading === null) this.focusMenu?.();
      else heading.focus();
    }
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  get editorOpen(): boolean {
    return this.editing;
  }

  closeEditor(): void {
    this.#close();
  }

  #track(): void {
    const { scope, coordinator } = draftScopeFor<string | null>(this, {
      id: this,
      current: () => normalise(this.draft),
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => (this.draft = value ?? ""),
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(this.#baseline);
  }

  openEditor(source?: "menu"): void {
    if (this.busy || this.editing) return;
    this.#openedFromMenu = source === "menu";
    this.panelInset = this.readPanelInset?.() ?? this.panelInset;
    this.#opening = { scopeKey: this.scopeKey, visit: this.visit };
    this.#baseline = normalise(this.note);
    this.draft = this.note ?? "";
    this.attempted = false;
    this.refusal = "";
    this.fieldRefusal = "";
    this.pending = null;
    this.editing = true;
  }

  #close(): void {
    if (!this.editing) return;
    const opening = this.#opening;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.editing = false;
    this.pending = null;
    this.#focusHeading = true;
    this.dispatchEvent(
      new CustomEvent("close-kitchen-note", { detail: opening, bubbles: true, composed: true }),
    );
  }

  #change(value: string): void {
    if (this.busy || this.pending !== null) return;
    this.draft = value;
    this.fieldRefusal = "";
    this.#scope?.changed();
  }

  #tooLong(): boolean {
    return (normalise(this.draft)?.length ?? 0) > 2000;
  }

  async #save(): Promise<void> {
    if (
      !this.isConnected ||
      !this.editing ||
      this.busy ||
      this.pending !== null ||
      saveActionState(this.#scope).unchanged
    )
      return;
    this.attempted = true;
    this.refusal = "";
    this.fieldRefusal = "";
    if (this.#tooLong()) {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    const detail: SaveKitchenNoteDetail = {
      ...this.#opening!,
      revision: this.revision,
      note: normalise(this.draft),
    };
    this.pending = detail;
    this.dispatchEvent(
      new CustomEvent<SaveKitchenNoteDetail>("save-kitchen-note", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #heading() {
    if (this.hideHeading) return nothing;
    if (this.tableLabel || this.billLabel) {
      if (this.note === null) return nothing;
      return html`<button
        class="table-note"
        type="button"
        data-edit
        ?disabled=${this.busy}
        @click=${() => this.openEditor()}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path
            d="M20 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2zM8 8h8M8 12h5"
          ></path>
        </svg>
        <span>
          <span class="note-label">${t("kitchen_note.table_title")}</span>
          <span class="note-value">${this.note}</span>
        </span>
        <wt-icon name="chevron-right" size="lg"></wt-icon>
      </button>`;
    }
    return html`<div class="heading">
      <wt-button
        data-edit
        variant="secondary"
        ?disabled=${this.busy}
        @click=${() => this.openEditor()}
      >
        ${this.note === null ? t("kitchen_note.add") : `${t("kitchen_note.heading")}: ${this.note}`}
      </wt-button>
    </div>`;
  }

  #editor() {
    const panelLabel = this.tableLabel || this.billLabel;
    const fullScreen = panelLabel !== "";
    const title = t(fullScreen ? "kitchen_note.table_title" : "kitchen_note.title");
    const allBills = this.tableLabel !== "" && this.scopeKey.startsWith("party:");
    const guidance = this.tableLabel
      ? [t("kitchen_note.table_hint"), allBills ? t("kitchen_note.table_allergies") : ""]
          .filter(Boolean)
          .join(" ")
      : this.billLabel
        ? t("kitchen_note.counter_hint")
        : "";
    const saving = this.busy || this.pending !== null;
    const action = saveActionState(this.#scope);
    const invalid = this.attempted && this.#tooLong();
    const fieldError = invalid ? t("kitchen_note.too_long") : this.fieldRefusal;
    const error = [fieldError ? t("form.fix_fields") : "", this.refusal].filter(Boolean).join(" ");
    const field = html`<wt-textarea
      name="kitchenNote"
      autocomplete="off"
      .label=${title}
      .hideLabel=${fullScreen}
      .placeholder=${t("kitchen_note.placeholder")}
      .hint=${guidance}
      .rows=${fullScreen ? 6 : 3}
      .value=${this.draft}
      .maxlength=${2000}
      .error=${fieldError}
      .invalid=${fullScreen && fieldError !== ""}
      ?disabled=${saving}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#change(event.detail.value);
      }}
    ></wt-textarea>`;
    const clear = html`<wt-button
      slot=${fullScreen ? "" : "secondary"}
      data-clear
      variant=${fullScreen ? "secondary" : "danger"}
      ?disabled=${saving || normalise(this.draft) === null}
      @click=${() => this.#change("")}
      >${t("kitchen_note.clear")}</wt-button
    >`;
    const save = html`<wt-button
      data-save
      variant=${action.variant}
      ?disabled=${saving || action.unchanged || invalid}
      @click=${() => void this.#save()}
      >${t("kitchen_note.save")}</wt-button
    >`;
    const close = (reason: "cancel" | "navigation") =>
      void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose(reason);
    return html`<wt-dialog
      ${trackDialog()}
      .fullScreen=${fullScreen}
      .panelInset=${this.panelInset}
      style=${this.panelInset > 0 ? "--wt-dialog-scrim: transparent" : nothing}
      aria-label=${title}
      .heading=${fullScreen ? "" : title}
      .open=${true}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) this.#close();
      }}
    >
      ${
        fullScreen
          ? html`<wt-full-screen-panel .bodyLabel=${title}>
              <wt-top-bar
                slot="header"
                .heading=${title}
                .subtitle=${
                  allBills
                    ? t("kitchen_note.table_scope").replace("{table}", () => this.tableLabel)
                    : this.tableLabel
                }
                .backLabel=${panelLabel}
                .backDisabled=${saving}
                @wt-back=${() => close("navigation")}
              ></wt-top-bar>
              <div class="table-fields">
                <p class="note-field-label" data-note-label aria-hidden="true">${title}</p>
                ${field}
                <p class="note-guidance" data-note-guidance aria-hidden="true">${guidance}</p>
              </div>
              <div class="table-foot" slot="footer">
                ${formMessage(error)}
                <wt-foot-button-bar layout="row">${clear} ${save}</wt-foot-button-bar>
              </div>
            </wt-full-screen-panel>`
          : html`<div class="fields">
              ${field}
              <wt-form-actions .error=${error}>
                <wt-button
                  slot="cancel"
                  data-cancel
                  variant="secondary"
                  ?disabled=${saving}
                  @click=${() => close("cancel")}
                  >${t("kitchen_note.cancel")}</wt-button
                >
                ${clear} ${save}
              </wt-form-actions>
            </div>`
      }
    </wt-dialog>`;
  }

  override render() {
    return html`${this.#heading()} ${this.editing ? this.#editor() : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-order-kitchen-note": TillOrderKitchenNote;
  }
}
