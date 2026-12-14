import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import {
  baseStyles,
  floorMapFillStyles,
  floorRingStyles,
  menuSheetSectionHeadingStyles,
  renderFloorPulse,
  renderFloorRing,
} from "@waitron/ui";
import { menuPanelWide } from "@waitron/ui/src/components/menu-panel-placement.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { t } from "../i18n/t.js";
import { billRefundSheetTitleStyles } from "./bill-refund-dialog.js";
import { trackDialog } from "./track-dialog.js";
import {
  KEY_BORDERS,
  KEY_COLOURS,
  KEY_ICONS,
  type KeyBorder,
  type KeyRow,
} from "../state/floor-key.js";

/** The floor map's Key button and the sheet it opens: what each table colour and border means, and the Held and Not sent list icons. */
@customElement("till-floor-key")
export class TillFloorKey extends LitElement {
  static override styles = [
    baseStyles,
    floorMapFillStyles,
    floorRingStyles,
    billRefundSheetTitleStyles,
    css`
      :host {
        display: block;
      }

      :host([covered]) {
        visibility: hidden;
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
        font-size: var(--wt-font-size-md);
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

      [data-sheet-heading]:first-of-type {
        padding-block-start: var(--wt-space-2);
      }

      .sheet-title {
        margin-block-end: var(--wt-space-2);
        padding-inline: var(--wt-menu-row-padding-start);
      }

      .row {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        min-block-size: var(--wt-tap-min);
        padding-block: var(--wt-space-1);
        padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-4);
        font-size: var(--wt-font-size-md);
        overflow-wrap: anywhere;
      }

      .row + .row {
        border-block-start: var(--wt-sheet-row-divider-width) solid var(--wt-color-border);
      }

      .row small {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: inherit;
      }

      .swatch {
        position: relative;
        flex: none;
        inline-size: calc(var(--wt-space-6) - var(--wt-space-1));
        block-size: calc(var(--wt-space-6) - var(--wt-space-1));
        margin-inline: calc(var(--wt-space-1) / 2) calc(1.5 * var(--wt-space-1));
        border: 1px solid transparent;
        border-radius: calc(1.5 * var(--wt-radius-sm));
      }

      .swatch[data-fill="free"] {
        border-color: var(--wt-color-field-line);
      }

      [data-floor-key-group="icons"] {
        display: grid;
        grid-template-columns: 50% 1fr;
        column-gap: var(--wt-space-3);
        padding-inline: var(--wt-menu-row-padding-start) var(--wt-space-4);
      }

      [data-floor-key-icon] {
        padding-inline: 0;
      }

      [data-floor-key-group="icons"] wt-icon {
        flex: none;
        inline-size: calc(var(--wt-space-6) - var(--wt-space-1));
        margin-inline: calc(var(--wt-space-1) / 2) calc(1.5 * var(--wt-space-1));
        justify-content: center;
        color: var(--wt-color-text-muted);
      }

      [data-floor-key-icon] + [data-floor-key-icon] {
        border-block-start: 0;
        gap: var(--wt-space-1);
      }

      .swatch[data-outline="clearing"] {
        border: var(--wt-space-1) dashed var(--wt-color-warning);
      }
    `,
  ];

  /** Set while a notice is over the map: hides the button and closes its sheet. The button keeps its
   * size, so the map keeps the space it made for it and no table moves. */
  @property({ type: Boolean, reflect: true }) covered = false;
  @state() private open = false;
  /** Whether the sheet is a wide panel, which keeps clear of the Key button beside it. */
  @state() private wide = false;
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

  readonly #measure = (): void => {
    this.wide = menuPanelWide(this);
  };

  readonly #open = (): void => {
    this.#measure();
    window.addEventListener("resize", this.#measure);
    this.open = true;
  };

  readonly #close = (): void => {
    window.removeEventListener("resize", this.#measure);
    this.open = false;
  };

  override willUpdate(): void {
    if (this.covered && this.open) this.#close();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("resize", this.#measure);
  }

  override render() {
    return html`<div class="tap" part="tap" @click=${this.#open}>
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
        ${trackDialog()}
        .open=${this.open}
        aria-label=${t("floor.key")}
        focus-sheet
        .anchor=${this.button}
        .clear=${this.wide ? this.button : null}
        align="end"
        @wt-step-sheet-dismiss=${this.#close}
      >
        <h2 class="sheet-title" slot="heading" data-floor-key-title>${t("floor.key")}</h2>
        <span data-sheet-heading>${t("floor.key_colours")}</span>
        <div data-floor-key-group="colours">${KEY_COLOURS.map((row) => this.#row(row))}</div>
        <span data-sheet-heading>${t("floor.key_borders")}</span>
        <div data-floor-key-group="borders">
          ${KEY_BORDERS.map((row) => this.#row(row, row.outline))}
        </div>
        <span data-sheet-heading>${t("floor.key_icons")}</span>
        <div data-floor-key-group="icons">
          ${KEY_ICONS.map(
            ({ icon, label }) =>
              html`<div class="row" data-floor-key-icon>
                <wt-icon name=${icon} aria-hidden="true"></wt-icon><span>${t(label)}</span>
              </div>`,
          )}
        </div>
      </wt-step-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-key": TillFloorKey;
  }
}
