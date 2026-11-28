import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

@customElement("wt-course-heading")
export class WtCourseHeading extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        position: relative;
        padding: var(--wt-space-3) var(--wt-space-4) var(--wt-course-heading-padding-bottom);
        background: var(--wt-color-bg);
      }

      /* The actions stay on the title's first line, and the title wraps left of them, while that
         leaves the title ten of its letter sizes; with less, they wrap as one group onto their own
         line. The row gap matches the top padding, so an action whose tap area
         spills into that padding spills into the gap, not the title. */
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: first baseline;
        gap: var(--wt-space-3) var(--wt-space-2);
      }

      [role="heading"] {
        flex: 1 1 calc(var(--wt-font-size-sm) * 10);
        min-width: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
        text-wrap: balance;
        overflow-wrap: anywhere;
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
    `,
  ];

  @property({ type: Number }) level = 3;

  /** An empty end group would still take its gap, so it is hidden until it holds something. */
  @state() private hasEnd = false;

  override render() {
    const level =
      Number.isInteger(this.level) && this.level >= 1 && this.level <= 6 ? this.level : 3;
    return html`
      <div class="line">
        <div role="heading" aria-level=${level}><slot></slot></div>
        <div class="end" ?hidden=${!this.hasEnd}>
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
