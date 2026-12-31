import { LitElement, css, html, nothing, unsafeCSS, type ReactiveControllerHost } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { CalendarColour } from "@waitron/shared";
import {
  baseStyles,
  formMessage,
  formMessageStyles,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import { SPECIAL_DAY_LINE, seasonTintStyles } from "./season-tint.js";
import { t } from "./strings.js";

export function watchPainterPhone(host: ReactiveControllerHost, sideways = false): MediaQueryList {
  const query = matchMedia(sideways ? "(width < 720px), (height < 480px)" : "(width < 720px)");
  const update = () => host.requestUpdate();
  host.addController({
    hostConnected: () => query.addEventListener("change", update),
    hostDisconnected: () => query.removeEventListener("change", update),
  });
  return query;
}

/** What the painter edits: a season's calendar colour, "special" for a special day, "" for none. */
export type PainterBand = CalendarColour | "special" | "";

/**
 * A painter's full-screen frame: an optional band in the colour of what it edits, above one bar
 * (close, heading, the `picker` and `link` slots, then Cancel, the `actions` slot and Save), over
 * the `row` slot and the default slot, which fills the rest of the screen so what it holds scrolls
 * inside itself and the bar stays put.
 *
 * The host owns the draft: it hands over the scope and coordinator `draftScopeFor` gave it, which
 * the frame uses when leaving, and `dirty`, which sets Save. It sends
 * `painter-save` when Save is pressed on a changed draft, and `painter-close` once it has closed,
 * however it closed.
 */
@customElement("painter-frame")
export class PainterFrame extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    seasonTintStyles,
    css`
      :host {
        display: contents;
      }
      wt-modal[data-list] {
        --wt-modal-inline-margin: var(--wt-space-1);
        --wt-modal-inline-padding: var(--wt-space-3);
        --painter-frame-gap: var(--wt-space-2);
      }
      @media (height < 480px) {
        wt-modal[data-list] {
          --painter-frame-gap: var(--wt-space-1);
        }
        [data-list] .band[data-edge] {
          margin-block-end: 0;
        }
      }
      [data-list] .row {
        display: contents;
      }
      [data-list] .footer:not([data-actions]) [data-test="cancel"] {
        margin-inline-end: auto;
      }
      [data-list] .footer wt-button::part(button) {
        padding-inline: var(--wt-space-2);
      }
      .frame {
        display: flex;
        flex-direction: column;
        gap: var(--painter-frame-gap, var(--wt-space-3));
        height: 100%;
      }
      header {
        flex: none;
        container-type: inline-size;
      }
      .band {
        block-size: var(--wt-space-2);
        border-radius: var(--wt-radius-full);
        /* Pulled up into the modal body's top padding (wt-dialog's --wt-space-5), so the band takes
           no height from the grid: on a phone in Spanish the grid has only about half the screen. */
        margin-block: calc(-1 * var(--wt-space-4)) var(--wt-space-2);
      }
      .band[data-edge] {
        margin-block-start: calc(-1 * var(--wt-space-5));
        margin-inline: calc(
          -1 * max(var(--wt-modal-inline-padding), var(--wt-help-badge-target) / 2)
        );
        border-radius: 0;
      }
      .band[data-tint] {
        background: var(--season-tint-line);
      }
      .band[data-special] {
        border-block-start: var(--wt-space-2) solid ${unsafeCSS(SPECIAL_DAY_LINE)};
        box-sizing: border-box;
      }
      .bar {
        display: grid;
        grid-template-columns: auto minmax(0, max-content) minmax(0, 1fr) auto auto;
        grid-template-areas: "close title picker link actions";
        align-items: center;
        gap: var(--wt-space-2) var(--wt-space-3);
      }
      @container (width >= 1120px) {
        .band[data-special] + .bar {
          grid-template-columns: auto minmax(0, max-content) minmax(min-content, 1fr) auto auto;
        }
        .band[data-special] + .bar .picker ::slotted(wt-segmented-control) {
          min-inline-size: max-content;
        }
      }
      @container (720px <= width < 1120px) {
        .band[data-special] + .bar {
          grid-template-columns: auto minmax(0, 1fr) auto auto;
          grid-template-areas:
            "title title title title"
            "close picker link actions";
        }
      }
      @container (width < 720px) {
        .bar {
          grid-template-columns: auto minmax(0, 1fr) auto;
          grid-template-areas:
            "close title actions"
            "picker picker picker"
            "link link link";
          column-gap: var(--wt-space-2);
        }
        .bar[data-footer] {
          row-gap: 0;
        }
        /* Beside a third button the heading would be squeezed to a word's width or less. */
        .bar[data-actions] {
          grid-template-areas:
            "close actions actions"
            "title title title"
            "picker picker picker"
            "link link link";
        }
        .bar[data-actions] .actions {
          justify-self: end;
        }
        /* Room on a phone for the heading beside Cancel and Save. */
        wt-button::part(button) {
          padding-inline: var(--wt-space-2);
        }
      }
      .close {
        grid-area: close;
      }
      h2 {
        grid-area: title;
        margin: 0;
        font-size: var(--wt-font-size-lg);
        line-height: 1.2;
        overflow-wrap: anywhere;
      }
      .picker {
        grid-area: picker;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        min-width: 0;
      }
      .link {
        grid-area: link;
        justify-self: end;
      }
      .link ::slotted(a) {
        color: var(--wt-color-primary-text);
      }
      .actions {
        grid-area: actions;
        display: flex;
        gap: var(--wt-space-2);
      }
      :is(.bar, .footer)[data-actions] [data-test="save"] {
        margin-inline-start: var(--wt-space-4);
      }
      [data-list] .footer[data-actions] .actions {
        flex-wrap: nowrap;
        align-items: center;
      }
      [data-list] .footer slot[name="actions"]::slotted(*) {
        margin-inline-end: var(--wt-space-1);
      }
      [data-list] .footer[data-actions] [data-test="save"] {
        margin-inline-start: auto;
      }
      .footer {
        inline-size: 100%;
        min-inline-size: 0;
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }
      .footer .actions {
        flex-wrap: wrap;
        justify-content: flex-end;
      }
      .context {
        display: flex;
        flex-wrap: wrap;
        column-gap: var(--wt-space-3);
      }
      .summary::slotted(*),
      .coverage::slotted(*) {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        overflow-wrap: anywhere;
      }
      .context .coverage::slotted(*) {
        margin-inline-start: auto;
      }
      .footer .coverage::slotted(*) {
        text-align: end;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        overflow: hidden;
      }
      header .form-message {
        max-width: none;
        --wt-form-message-margin: var(--wt-space-4) 0 0;
      }
      .footer .form-message {
        --wt-form-message-margin: 0 0 var(--wt-space-1);
      }
      [role="status"] {
        margin: var(--wt-space-2) 0 0;
        overflow-wrap: anywhere;
      }
      .row {
        flex: none;
      }
      .content {
        flex: 1 1 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
      }
      .content ::slotted(*) {
        flex: 1 1 0;
        min-height: 0;
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property() heading = "";
  @property({ attribute: false }) scope?: Pick<DraftScope<unknown>, "id">;
  /** The host's `scope.isDirty()`, passed on each render: the frame cannot see the draft change. */
  @property({ type: Boolean }) dirty = false;
  @property({ type: Boolean }) invalid = false;
  /** From `draftScopeFor`; without one, leaving never asks. */
  @property({ attribute: false }) coordinator?: LeaveCoordinator;
  /** A save is in flight: Save shows it, and nothing closes the frame. */
  @property({ type: Boolean }) busy = false;
  @property() notice = "";
  @property() refusal = "";
  @property() band: PainterBand = "";
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) phoneFooter = false;

  @property({ type: Boolean }) phoneList = false;
  private readonly phone = watchPainterPhone(this);

  /** The `actions` slot holds something, which takes the heading's room on a phone. */
  @state() private hasActions = false;

  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    if (!this.scope || !this.coordinator) return true;
    const outcome = await this.coordinator.request({
      scopes: [this.scope.id],
      reason,
      proceed() {},
    });
    return outcome === "proceeded" && !this.busy;
  };

  private close(reason: LeaveReason) {
    if (!this.busy) void this.renderRoot.querySelector("wt-modal")?.requestClose(reason);
  }

  private save() {
    if (this.busy || this.invalid || saveActionState({ isDirty: () => this.dirty }).unchanged)
      return;
    this.dispatchEvent(new CustomEvent("painter-save", { bubbles: true, composed: true }));
  }

  private actions() {
    if (this.readOnly)
      return this.phoneList
        ? html`<div class="actions">
            <wt-button data-test="cancel" variant="secondary" @click=${() => this.close("cancel")}
              >${t("painter.close")}</wt-button
            >
          </div>`
        : nothing;
    const action = saveActionState({ isDirty: () => this.dirty });
    return html`<div class="actions">
      <wt-button
        data-test="cancel"
        variant="secondary"
        ?disabled=${this.busy}
        @click=${() => this.close("cancel")}
        >${t("hours.cancel")}</wt-button
      >
      <slot
        name="actions"
        @slotchange=${(event: Event) => {
          this.hasActions = (event.target as HTMLSlotElement).assignedElements().length > 0;
        }}
      ></slot>
      <wt-button
        data-test="save"
        variant=${action.variant}
        ?disabled=${action.unchanged || this.invalid}
        ?loading=${this.busy}
        @click=${() => this.save()}
        >${t("hours.save")}</wt-button
      >
    </div>`;
  }

  override render() {
    const footer = this.phoneList || (this.phoneFooter && this.phone.matches && !this.readOnly);
    const coverage = html`<slot class="coverage" name="coverage"></slot>`;
    return html`<wt-modal
      size="full"
      ?data-list=${this.phoneList}
      .open=${this.open}
      .dismissible=${!this.busy}
      .beforeClose=${this.beforeClose}
      aria-label=${this.heading}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.open = false;
        this.dispatchEvent(new CustomEvent("painter-close", { bubbles: true, composed: true }));
      }}
    >
      <div class="frame">
        <header>
          ${
            this.band
              ? html`<div
                  class="band"
                  data-test="band"
                  aria-hidden="true"
                  data-tint=${this.band === "special" ? nothing : this.band}
                  ?data-special=${this.band === "special"}
                  ?data-edge=${this.phoneFooter}
                ></div>`
              : nothing
          }
          <div
            class="bar"
            ?data-footer=${footer}
            ?data-actions=${!footer && this.hasActions && !this.readOnly}
          >
            <wt-button
              class="close"
              data-test="dismiss"
              variant="ghost"
              aria-label=${t("painter.close")}
              ?disabled=${this.busy}
              @click=${() => this.close("navigation")}
              ><wt-icon name="close"></wt-icon
            ></wt-button>
            <h2>${this.heading}</h2>
            <div class="picker"><slot name="picker"></slot></div>
            <div class="link"><slot name="link"></slot></div>
            ${footer ? nothing : this.actions()}
          </div>
          <div class="context">
            <slot class="summary" name="summary"></slot>${footer ? nothing : coverage}
          </div>
          <slot name="hint"></slot>
          ${this.notice ? html`<p role="status">${this.notice}</p>` : nothing}
          ${footer ? nothing : formMessage(this.refusal)}
        </header>
        <div class="row"><slot name="row"></slot></div>
        <div class="content"><slot></slot></div>
      </div>
      ${
        footer
          ? html`<div class="footer" slot="footer" ?data-actions=${this.hasActions}>
              ${coverage}${formMessage(this.refusal)}${this.actions()}
            </div>`
          : nothing
      }
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "painter-frame": PainterFrame;
  }
}
