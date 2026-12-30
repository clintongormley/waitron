import { LitElement, css, html, nothing, type PropertyValues } from "lit";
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
  blocks: readonly {
    start: number;
    end: number;
    colour: CalendarColour;
    lane?: number;
    lanes?: number;
  }[];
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
        --day-gap: var(--wt-space-1);
        gap: var(--day-gap);
      }
      @media (width < 375px) {
        :host {
          --day-gap: calc(var(--wt-space-1) * 0.75);
        }
      }
      wt-choice-tile {
        flex: 1 0 max(var(--wt-tap-min), (100% - 6 * var(--day-gap)) / 7);
        min-inline-size: min-content;
      }
      wt-choice-tile::part(button) {
        justify-content: center;
        padding-inline: var(--wt-space-1);
        padding-block: calc(
          var(--wt-space-2) + var(--wt-field-line-width-active) - var(--wt-choice-border-width)
        );
      }
      wt-choice-tile[aria-invalid="true"]::part(button) {
        border-color: var(--wt-color-danger);
        box-shadow: inset 0 0 0 1px var(--wt-color-danger);
      }
      wt-choice-tile::part(label) {
        white-space: nowrap;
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
        border-radius: var(--wt-radius-sm);
        overflow: hidden;
      }
      @media (height >= 480px) {
        .bar {
          margin-block-start: var(--wt-space-1);
        }
      }
      @media (height < 480px) {
        .bar {
          block-size: var(--wt-space-5);
        }
        wt-choice-tile::part(button) {
          min-block-size: var(--wt-tap-min);
          padding-block: calc(var(--wt-field-line-width-active) - var(--wt-choice-border-width));
        }
      }
      .bar span {
        position: absolute;
        background: var(--period-fill);
      }
    `,
  ];

  protected override updated(changes: PropertyValues) {
    if (!changes.has("selected")) return;
    const tile = this.shadowRoot!.querySelector<HTMLElement>("wt-choice-tile[selected]");
    if (!tile) return;
    const edge = tile.getBoundingClientRect();
    const box = this.getBoundingClientRect();
    this.scrollLeft += Math.min(0, edge.left - box.left) + Math.max(0, edge.right - box.right);
  }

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
              ({ start, end, colour, lane = 0, lanes = 1 }) =>
                html`<span
                  data-colour=${colour}
                  style=${styleMap({
                    insetInlineStart: `${(100 * lane) / lanes}%`,
                    inlineSize: `${100 / lanes}%`,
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
