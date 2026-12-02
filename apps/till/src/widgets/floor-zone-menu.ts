import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, inNumberOrder } from "@waitron/ui";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import { shownName, sparesOf, takenOffOf } from "../state/floor-today.js";
import { trackDialog } from "./track-dialog.js";
import type { FloorMenuLayer } from "./floor-menu-layers.js";

type Dialog = "spares" | "taken-off" | "reset";

const inNameOrder = (tables: TableState[]): TableState[] =>
  tables.sort((a, b) => inNumberOrder(shownName(a), shownName(b)));

@customElement("till-floor-zone-menu")
export class TillFloorZoneMenu extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host([embedded]) {
        position: absolute;
      }

      wt-row-actions[hidden] {
        display: none;
      }

      .rows {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }

      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }

      .empty {
        margin: 0;
        color: var(--wt-color-text-muted);
      }

      .heading {
        margin: 0;
        padding: var(--wt-space-2) var(--wt-space-4) 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  @property({ attribute: false }) zone: FloorZone | null = null;
  @property({ attribute: false }) tables: TableState[] = [];
  /** Below the till's phone width the List/Map toggle lives here, above a heading for the zone's items. */
  @property({ type: Boolean }) phone = false;
  @property({ type: Boolean, reflect: true }) embedded = false;
  @property() view: "map" | "list" = "map";
  /** Whether this device may change this zone's plan today; without it only a phone's toggle is offered. */
  @property({ type: Boolean }) canChangeToday = false;
  @state() private open: Dialog | null = null;

  #emit(type: string, detail: object): void {
    this.open = null;
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #cancel(): TemplateResult {
    return html`<wt-button
      slot="footer"
      data-cancel
      variant="secondary"
      @click=${() => (this.open = null)}
    >
      ${t("action.cancel")}
    </wt-button>`;
  }

  #dialog(name: Dialog, heading: string, body: TemplateResult): TemplateResult {
    return html`<wt-dialog
      ${trackDialog()}
      data-dialog=${name}
      .open=${this.open === name}
      .heading=${heading}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (this.open === name) this.open = null;
      }}
    >
      ${this.open === name ? body : nothing}
    </wt-dialog>`;
  }

  #spares(): TemplateResult {
    const spares = inNameOrder(sparesOf(this.tables));
    return html`${
      spares.length === 0
        ? html`<p class="empty" data-empty>${t("floor.no_spares")}</p>`
        : html`<div class="rows">
            ${spares.map(
              (table) =>
                html`<wt-button
                  data-spare=${table.id}
                  variant="secondary"
                  @click=${() => this.#emit("zone-place-spare", { tableId: table.id })}
                >
                  ${shownName(table)}
                </wt-button>`,
            )}
          </div>`
    }
    ${this.#cancel()}`;
  }

  #takenOff(): TemplateResult {
    const takenOff = inNameOrder(takenOffOf(this.tables));
    return html`${
      takenOff.length === 0
        ? html`<p class="empty" data-empty>${t("floor.none_taken_off")}</p>`
        : html`<div class="rows">
            ${takenOff.map(
              (table) =>
                html`<div class="row" data-taken-off=${table.id}>
                  <span data-label>${shownName(table)}</span>
                  <wt-button
                    data-put-back
                    variant="secondary"
                    @click=${() => this.#emit("zone-put-back", { tableId: table.id })}
                  >
                    ${t("floor.put_back")}
                  </wt-button>
                </div>`,
            )}
          </div>`
    }
    ${this.#cancel()}`;
  }

  #reset(zone: FloorZone): TemplateResult {
    return html`<p data-reset-body>${t("floor.reset_body")}</p>
      ${this.#cancel()}
      <wt-button
        slot="footer"
        data-reset-confirm
        variant="danger"
        @click=${() => this.#emit("zone-reset", { zoneId: zone.id })}
      >
        ${t("floor.reset_confirm")}
      </wt-button>`;
  }

  openPlanAction(action: Dialog): void {
    if (
      this.canChangeToday &&
      this.zone &&
      (action !== "reset" || this.zone.layoutSetName !== null)
    )
      this.open = action;
  }

  layoutLayer(): FloorMenuLayer | undefined {
    const zone = this.zone;
    if (!zone || !this.canChangeToday) return undefined;
    const setName = zone.layoutSetName;
    const row = (action: Dialog, label: string, value: string | number = "") => {
      const empty = value === 0;
      return html`<button
        type="button"
        role="menuitem"
        data-row-choice
        data-menu-item=${action}
        ?disabled=${empty}
        aria-disabled=${empty ? "true" : nothing}
        @click=${() => this.openPlanAction(action)}
      >
        <wt-menu-row
          label=${label}
          .value=${empty ? t("floor.no_tables_in_layout") : value}
          .chevron=${!empty}
          divider
        ></wt-menu-row>
      </button>`;
    };
    const heading = t("floor.until_next_service");
    const description = t("floor.zone_layout_subtitle");
    return {
      key: zone.id,
      label: t("floor.zone_layout").replace("{zone}", () => zone.name),
      description:
        setName === null
          ? description
          : `${description}, ${t("floor.zone_layout_set").replace("{set}", () => setName)}`,
      rows: html`<span data-sheet-heading aria-hidden="true">${heading}</span>
        <div data-sheet-group role="group" aria-label=${heading}>
          ${row("spares", t("floor.add_spare"), sparesOf(this.tables).length)}
          ${row("taken-off", t("floor.taken_off_service"), takenOffOf(this.tables).length)}
          ${
            setName === null
              ? nothing
              : row(
                  "reset",
                  t("floor.return_to_plan").replace("{set}", () => setName),
                )
          }
        </div>`,
    };
  }

  #planRows(): TemplateResult | typeof nothing {
    const zone = this.zone;
    if (!zone || !this.canChangeToday) return nothing;
    const setName = zone.layoutSetName;
    const row = (item: Dialog, label: string, icon: string) =>
      html`<wt-button icon=${icon} data-menu-item=${item} @click=${() => this.openPlanAction(item)}
        >${label}</wt-button
      >`;
    const heading = this.phone
      ? html`<p class="heading" data-menu-heading>
          ${t("floor.zone_menu_heading").replace("{zone}", () => zone.name)}
        </p>`
      : nothing;
    return html`${heading}${row("spares", t("floor.add_spare"), "menu-add")}
    ${row("taken-off", t("floor.taken_off"), "menu-open")}
    ${
      setName === null
        ? nothing
        : row(
            "reset",
            t("floor.reset_plan").replace("{set}", () => setName),
            "menu-reset-plan",
          )
    }`;
  }

  override render() {
    const zone = this.zone;
    const planned = zone !== null && this.canChangeToday;
    if (!planned && !this.phone) return nothing;
    return html`<wt-row-actions
        label=${planned ? t("floor.zone_menu") : t("floor.view_menu")}
        align="end"
        ?hidden=${this.embedded}
      >
        ${
          this.phone && !this.embedded
            ? html`<wt-button
                icon=${this.view === "map" ? "menu-list" : "menu-map"}
                data-menu-item="view"
                @click=${() => this.#emit("zone-toggle-view", {})}
              >
                ${this.view === "map" ? t("floor.view_list") : t("floor.view_map")}
              </wt-button>`
            : nothing
        }
        ${this.embedded ? nothing : this.#planRows()}
      </wt-row-actions>
      ${
        planned
          ? html`${this.#dialog("spares", t("floor.add_spare"), this.#spares())}
            ${this.#dialog("taken-off", t("floor.taken_off"), this.#takenOff())}
            ${this.#dialog(
              "reset",
              t("floor.reset_title").replace("{zone}", () => zone.name),
              this.#reset(zone),
            )}`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-floor-zone-menu": TillFloorZoneMenu;
  }
}
