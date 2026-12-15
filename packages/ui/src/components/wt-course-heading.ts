import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, disabledStyles, visuallyHiddenStyles } from "../base-styles.js";
import { foldMarker, foldMarkerStyles } from "../fold-marker.js";
import "./wt-icon.js";
import "./wt-lozenge.js";

export type WtCourseHeadingMark = "" | "sent" | "now" | "held";

/** The page passes the mark's word in its own language as `markLabel`. */
@customElement("wt-course-heading")
export class WtCourseHeading extends LitElement {
  static override styles = [
    baseStyles,
    foldMarkerStyles,
    css`
      :host {
        display: block;
        position: relative;
        padding: var(--wt-space-3) var(--wt-space-4) var(--wt-course-heading-padding-bottom);
        background: var(--wt-color-bg);
      }

      :host([dropping]) {
        background: var(--wt-color-surface-lifted);
        outline: var(--wt-field-line-width-active) dashed var(--wt-color-primary);
        outline-offset: calc(-1 * var(--wt-space-1));
        border-radius: calc(var(--wt-radius-sm) * 1.5);
      }

      /* By default the mark and action stay on the title's first line, and the title wraps left of them,
         while that leaves the title ten of its letter sizes; with less, they wrap as one group
         onto their own line. The row gap matches the top padding, so an action whose tap area
         spills into that padding spills into the gap, not the title. */
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: first baseline;
        gap: var(--wt-space-3) var(--wt-space-2);
      }

      [role="heading"] {
        flex: 1 1 var(--wt-course-heading-title-basis, calc(var(--wt-font-size-sm) * 10));
        min-width: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
        text-wrap: balance;
        overflow-wrap: anywhere;
      }

      .visually-hidden {
        ${visuallyHiddenStyles}
        text-transform: none;
      }

      .course-toggle {
        border: 0;
        padding: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        letter-spacing: inherit;
        text-transform: inherit;
        text-align: start;
        display: flex;
        align-items: first baseline;
        width: 100%;
        position: relative;
        cursor: pointer;
      }

      .course-toggle::before {
        content: "";
        position: absolute;
        inset-inline: 0;
        inset-block-start: 50%;
        transform: translateY(-50%);
        min-height: var(--wt-tap-min);
      }

      .course-toggle > .fold-marker {
        margin-inline-end: var(--wt-space-2);
      }

      .course-title {
        min-inline-size: 0;
        overflow-wrap: break-word;
      }

      .course-toggle:focus-visible {
        outline: var(--wt-focus-ring);
      }

      .end {
        display: flex;
        flex: none;
        margin-inline-start: auto;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .end[hidden] {
        display: none;
      }

      /* Baseline, so the pill's baseline, which the line aligns with the title's, is its word's
         rather than the bottom edge of the icon, which has none. */
      .mark {
        display: inline-flex;
        align-items: baseline;
        gap: var(--wt-space-1);
        padding: var(--wt-space-1) var(--wt-space-2);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-tab-ready-tint);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .mark.now {
        background: var(--wt-color-primary);
        color: var(--wt-color-on-primary);
      }

      button.mark.held {
        background: var(--wt-color-surface-sunken);
        color: var(--wt-color-text);
        box-shadow: inset 0 0 0 var(--wt-field-line-width) var(--wt-color-field-line);
      }

      .mark wt-icon {
        align-self: center;
        color: var(--wt-color-success);
      }

      button.mark {
        border: 0;
        cursor: pointer;
        font-family: inherit;
        position: relative;
      }

      button.mark::before {
        content: "";
        position: absolute;
        inset-inline: 0;
        inset-block-start: 50%;
        transform: translateY(-50%);
        block-size: var(--wt-tap-min);
      }

      button.mark:disabled {
        ${disabledStyles}
      }

      button.mark wt-icon {
        color: inherit;
      }

      @media (forced-colors: active) {
        .mark,
        button.mark {
          border: var(--wt-field-line-width) solid CanvasText;
          padding: calc(var(--wt-space-1) - var(--wt-field-line-width))
            calc(var(--wt-space-2) - var(--wt-field-line-width));
        }
      }
    `,
  ];

  @property() mark: WtCourseHeadingMark = "";

  @property({ attribute: "mark-label" }) markLabel = "";

  @property({ type: Boolean, attribute: "mark-action" }) markAction = false;

  @property({ type: Boolean, attribute: "mark-disabled" }) markDisabled = false;

  @property({ attribute: "mark-hint" }) markHint = "";

  @property({ type: Number }) level = 3;

  @property({ attribute: false }) expanded?: boolean;

  /** Something dragged is over this heading and would join its group if dropped. */
  @property({ type: Boolean, reflect: true }) dropping = false;

  /** An empty end group would still take its gap, so it is hidden until it holds something. */
  @state() private hasEnd = false;

  focusMark(): void {
    this.renderRoot.querySelector<HTMLButtonElement>("button.mark")?.focus();
  }

  override focus(options?: FocusOptions): void {
    const toggle = this.renderRoot.querySelector<HTMLButtonElement>(".course-toggle");
    if (toggle) toggle.focus(options);
    else super.focus(options);
  }

  #activateMark(event: Event): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-mark-action", {
        bubbles: true,
        composed: true,
        detail: { mark: this.mark },
      }),
    );
  }

  override render() {
    const level =
      Number.isInteger(this.level) && this.level >= 1 && this.level <= 6 ? this.level : 3;
    const marked = this.mark === "sent" || this.mark === "now" || this.mark === "held";
    const actionable = this.markAction && (this.mark === "now" || this.mark === "held");
    // The mark is drawn in the end group, beside the action, but its word belongs to the heading
    // for assistive technology, so the heading carries it unseen and the drawn pill is hidden.
    return html`
      <div class="line">
        <div id="course" role="heading" aria-level=${level}>
          ${
            this.expanded === undefined
              ? html`<slot></slot>`
              : html`<button
                  type="button"
                  class="course-toggle"
                  aria-expanded=${this.expanded}
                  @click=${(event: Event) => {
                    event.stopPropagation();
                    this.dispatchEvent(
                      new CustomEvent("wt-toggle", {
                        detail: { open: !this.expanded },
                        bubbles: true,
                        composed: true,
                      }),
                    );
                  }}
                >
                  ${foldMarker}
                  <span class="course-title"><slot></slot></span>
                </button>`
          }${
            marked && !actionable
              ? html`<span class="visually-hidden">${this.markLabel}</span>`
              : nothing
          }
        </div>
        <div class="end" ?hidden=${!marked && !this.hasEnd}>
          ${
            actionable
              ? html`<button
                    type="button"
                    part="mark"
                    class="mark ${this.mark}"
                    aria-labelledby="mark-label course"
                    aria-describedby=${this.markHint === "" ? nothing : "mark-hint"}
                    ?disabled=${this.markDisabled}
                    @click=${this.#activateMark}
                  >
                    <span id="mark-label">${this.markLabel}</span
                    ><wt-icon name="menu-move" aria-hidden="true"></wt-icon></button
                  >${this.markHint === "" ? nothing : html`<span id="mark-hint" hidden>${this.markHint}</span>`}`
              : this.mark === "held"
                ? html`<wt-lozenge part="mark" aria-hidden="true">${this.markLabel}</wt-lozenge>`
                : marked
                  ? html`<span part="mark" class="mark ${this.mark}" aria-hidden="true"
                      >${
                        this.mark === "sent"
                          ? html`<wt-icon name="check" size="sm" aria-hidden="true"></wt-icon>`
                          : nothing
                      }<span>${this.markLabel}</span></span
                    >`
                  : nothing
          }
          <slot
            name="end"
            @slotchange=${(event: Event) => {
              this.hasEnd = (event.target as HTMLSlotElement).assignedElements().length > 0;
            }}
          ></slot>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-course-heading": WtCourseHeading;
  }
}
