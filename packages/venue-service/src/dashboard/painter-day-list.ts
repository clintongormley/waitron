import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { formatTimeRange } from "@waitron/shared";
import { t } from "./strings.js";
import { rowLinkChevron } from "@waitron/ui";
import type { CalendarColour } from "../hours-types.js";
import { closedHatch, periodColourStyles } from "./period-colour-styles.js";

export interface PainterDayRow {
  name: string;
  invalid?: boolean;
  times?: string;
  startsAt?: string;
  colour?: CalendarColour;
  inherited?: boolean;
  muted?: boolean;
  striped?: boolean;
  open?: () => void;
}

export function closedGap(start: string, end: string, open?: () => void): PainterDayRow {
  return { name: t("hours.closed"), muted: true, times: formatTimeRange(start, end), open };
}

@customElement("painter-day-list")
export class PainterDayList extends LitElement {
  @property({ attribute: false }) rows: readonly PainterDayRow[] = [];

  static override styles = [
    periodColourStyles,
    css`
      :host {
        display: block;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      button,
      div {
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        inline-size: 100%;
        min-block-size: calc(3 * var(--wt-space-4));
        padding: var(--wt-space-2) var(--wt-space-3);
        background: transparent;
        border: 0;
        color: inherit;
        font: inherit;
        text-align: start;
        font-variant-numeric: tabular-nums;
      }
      :is(button, div) + :is(button, div) {
        border-block-start: 1px solid var(--wt-color-border);
      }
      button {
        cursor: pointer;
      }
      [aria-invalid="true"] {
        box-shadow: inset 0 0 0 var(--wt-field-line-width-active) var(--wt-color-danger);
      }
      button:focus-visible {
        outline: var(--wt-focus-ring);
      }
      .muted,
      wt-icon {
        color: var(--wt-color-text-muted);
      }
      b {
        flex: 1;
        overflow-wrap: anywhere;
      }
      i {
        flex: none;
        inline-size: var(--wt-space-3);
        block-size: var(--wt-space-3);
        background: var(--period-fill, var(--wt-color-border));
      }
      .muted b {
        font-weight: normal;
      }
      .muted i[data-colour] {
        opacity: 0.5;
      }
      i {
        border-radius: var(--wt-radius-sm);
      }
      div:has(~ button),
      button ~ div {
        padding-inline-end: calc(var(--wt-space-3) + var(--wt-space-2) + var(--wt-font-size-lg));
      }
      .striped {
        --closed-hatch-stripe: var(--wt-color-text-muted);
        background: ${closedHatch};
      }
    `,
  ];

  override render() {
    return this.rows.map(
      ({ name, times, startsAt, colour, muted, inherited, striped, open, invalid }) => {
        const content = html`${
          times
            ? html`<i
                aria-hidden="true"
                data-colour=${colour ?? nothing}
                class=${striped ? "striped" : nothing}
              ></i>`
            : nothing
        }<b>${inherited ? html`<span aria-hidden="true">↳ </span>` : nothing}${name}</b>${times}`;
        const tone = muted || inherited ? "muted" : nothing;
        return open
          ? html`<button
              type="button"
              data-starts=${startsAt ?? nothing}
              aria-invalid=${invalid ? "true" : nothing}
              class=${tone}
              @click=${open}
            >
              ${content}${rowLinkChevron()}
            </button>`
          : html`<div aria-invalid=${invalid ? "true" : nothing} class=${tone}>${content}</div>`;
      },
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "painter-day-list": PainterDayList;
  }
}
