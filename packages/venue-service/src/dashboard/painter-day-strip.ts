import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import type { CalendarColour } from "../hours-types.js";
import { periodColourStyles } from "./period-colour-styles.js";

export interface PainterDay {
  key: string;
  invalid?: boolean;
  label: string;
  name: string;
  /** Minutes from the business day's start. */
  blocks: readonly { start: number; end: number; colour: CalendarColour }[];
}

@customElement("painter-day-strip")
export class PainterDayStrip extends LitElement {
  @property({ attribute: false }) days: readonly PainterDay[] = [];
  @property() selected = "";

  static override styles = [
    periodColourStyles,
    css`
      :host {
        display: flex;
        overflow-x: auto;
        gap: var(--wt-space-1);
      }
      @media (width < 375px) {
        :host {
          gap: calc(var(--wt-space-1) * 0.75);
        }
      }
      wt-choice-tile {
        flex: 1 0 var(--wt-tap-min);
        min-inline-size: 0;
      }
      wt-choice-tile::part(button) {
        justify-content: center;
        padding: var(--wt-space-1) 0;
      }
      wt-choice-tile[selected]::part(button) {
        background: var(--wt-color-row-selected);
      }
      wt-choice-tile[aria-invalid="true"]::part(button) {
        border-color: var(--wt-color-danger);
        box-shadow: inset 0 0 0 1px var(--wt-color-danger);
      }
      wt-choice-tile::part(label) {
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .bar {
        display: block;
        position: relative;
        margin-inline: auto;
        inline-size: var(--wt-space-4);
        block-size: calc(10 * var(--wt-space-1));
        background: var(--wt-color-border);
      }
      .bar span {
        position: absolute;
        inset-inline: 0;
        background: var(--period-fill);
      }
    `,
  ];

  override render() {
    return this.days.map(
      ({ key, label, name, blocks, invalid }) => html`
        <wt-choice-tile
          aria-invalid=${invalid ? "true" : nothing}
          centered
          check-position="hidden"
          .label=${label}
          .accessibleName=${name}
          ?selected=${key === this.selected}
          @click=${() => this.dispatchEvent(new CustomEvent("day-pick", { detail: key }))}
        >
          <span slot="detail" class="bar" aria-hidden="true"
            >${blocks.map(
              ({ start, end, colour }) =>
                html`<span
                  data-colour=${colour}
                  style=${styleMap({
                    top: `${(100 * start) / 1440}%`,
                    height: `${(100 * (end - start)) / 1440}%`,
                  })}
                ></span>`,
            )}</span
          >
        </wt-choice-tile>
      `,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "painter-day-strip": PainterDayStrip;
  }
}
