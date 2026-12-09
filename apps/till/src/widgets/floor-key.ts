import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, query, state } from "lit/decorators.js";
import {
  baseStyles,
  floorMapFillStyles,
  floorRingStyles,
  menuSheetSectionHeadingStyles,
  renderFloorPulse,
  renderFloorRing,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { t } from "../i18n/t.js";
import { KEY_BORDERS, KEY_COLOURS, type KeyBorder, type KeyRow } from "../state/floor-key.js";

/** The floor map's Key button and the sheet it opens: what each table colour and border means. */
@customElement("till-floor-key")
export class TillFloorKey extends LitElement {
  static override styles = [
    baseStyles,
    floorMapFillStyles,
    floorRingStyles,
    css`
      :host {
        display: block;
      }

      .tap {
        display: flex;
        padding: calc((var(--wt-tap-min) - var(--wt-space-6) - var(--wt-space-1)) / 2);
        cursor: pointer;
      }

      wt-button {
        --wt-action-radius: var(--wt-radius-full);
        --wt-action-gap: var(--wt-space-2);
      }

      wt-button::part(button) {
        min-block-size: calc(var(--wt-space-6) + var(--wt-space-1));
      }

      .button-swatch {
        inline-size: var(--wt-space-3);
        block-size: var(--wt-space-3);
        border-radius: calc(var(--wt-radius-sm) / 2);
        background: conic-gradient(
          var(--wt-color-table-free) 0 25%,
          var(--wt-color-table-seated) 0 50%,
          var(--wt-color-table-bill) 0 75%,
          var(--wt-color-warning) 0
        );
      }

      [data-sheet-heading] {
        ${menuSheetSectionHeadingStyles}
        display: block;
      }

      .row {
        display: flex;
        align-items: center;
        gap: var(--wt-menu-row-gap);
        min-block-size: var(--wt-menu-row-height);
        padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-4);
        font-size: var(--wt-menu-row-label-size);
        overflow-wrap: anywhere;
      }

      .row small {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      /* As the map draws a table's shape (floor-map-styles.ts), with the till's line on a fill. */
      .swatch {
        position: relative;
        flex: none;
        inline-size: var(--wt-space-6);
        block-size: var(--wt-space-6);
        margin: var(--wt-space-1);
        border: 1px solid var(--wt-color-field-line);
        border-radius: var(--wt-radius-sm);
      }

      .swatch:not([data-fill="free"], [data-fill="plain"]) {
        border-color: transparent;
      }

      .swatch[data-outline="clearing"] {
        border: var(--wt-space-1) dashed var(--wt-color-warning);
      }
    `,
  ];

  @state() private open = false;
  @query("wt-button") private button!: HTMLElement | null;

  #row(row: KeyRow, outline?: KeyBorder["outline"]): TemplateResult {
    return html`<div class="row" data-floor-key-row=${outline ?? row.fill}>
      <span
        class="swatch"
        data-fill=${row.fill}
        data-outline=${outline ?? nothing}
        aria-hidden="true"
        >${outline === "waiting" || outline === "overdue" ? renderFloorRing(outline, false, { onFill: true }) : nothing}${renderFloorPulse(row.pulse ?? null, true)}</span
      ><span
        >${t(row.label)}${row.detail === undefined ? nothing : html` <small>${t(row.detail)}</small>`}</span
      >
    </div>`;
  }

  override render() {
    return html`<div class="tap" @click=${() => (this.open = true)}>
        <wt-button
          data-floor-key-button
          size="sm"
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded=${String(this.open)}
          ><span class="button-swatch" aria-hidden="true"></span>${t("floor.key")}</wt-button
        >
      </div>
      <wt-step-sheet
        .open=${this.open}
        heading=${t("floor.key")}
        focus-sheet
        .anchor=${this.button}
        align="end"
        @wt-step-sheet-dismiss=${() => (this.open = false)}
      >
        <span data-sheet-heading>${t("floor.key_colours")}</span>
        <div data-floor-key-group="colours">${KEY_COLOURS.map((row) => this.#row(row))}</div>
        <span data-sheet-heading>${t("floor.key_borders")}</span>
        <div data-floor-key-group="borders">
          ${KEY_BORDERS.map((row) => this.#row(row, row.outline))}
        </div>
      </wt-step-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-key": TillFloorKey;
  }
}
