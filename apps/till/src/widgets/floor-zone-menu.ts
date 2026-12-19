import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, floorMapFillStyles, inNumberOrder, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { clockTime, countText, fill, t } from "../i18n/t.js";
import {
  groupName,
  FLOOR_JOIN_SEPARATOR,
  joinMembersById,
  shownName,
  sparesOf,
  takenOffOf,
  tightName,
} from "../state/floor-today.js";
import { seatsFor } from "../state/floor-map.js";
import { trackDialog } from "./track-dialog.js";
import type { FloorMenuLayer } from "./floor-menu-layers.js";

import { LayoutWarnings } from "../screens/floor-layout-warnings.js";
import type { TillApi } from "../api/client.js";
import { bookingWarning } from "./seat-dialog.js";
import { tableWarningBandStyles } from "./table-status.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";

type Dialog = "update" | "spares" | "taken-off" | "reset";

const inNameOrder = (tables: TableState[]): TableState[] =>
  tables.sort((a, b) => inNumberOrder(shownName(a), shownName(b)));

@customElement("till-floor-zone-menu")
export class TillFloorZoneMenu extends LitElement {
  static override styles = [
    baseStyles,
    tableWarningBandStyles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    floorMapFillStyles,
    css`
      :host([embedded]) {
        position: absolute;
      }

      wt-dialog[data-dialog="reset"]::part(dialog),
      wt-dialog[data-dialog="update"]::part(dialog) {
        box-sizing: border-box;
        inline-size: var(--wt-modal-compact-width);
      }

      .table-warning-bands wt-placeholder {
        block-size: var(--wt-tap-min);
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

      .taken-rows {
        max-inline-size: var(--wt-form-max-width);
        margin-inline: auto;
        padding: var(--wt-space-4);
      }

      .taken-row {
        min-block-size: calc(2 * var(--wt-space-6));
        gap: calc((var(--wt-space-3) + var(--wt-space-4)) / 2);
        padding-inline: var(--wt-space-4);
        border-block-end: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
      }

      .taken-swatch {
        display: grid;
        place-items: center;
        inline-size: var(--wt-tap-min);
        block-size: var(--wt-tap-min);
        flex: none;
        border-radius: var(--wt-radius-md);
        font-weight: var(--wt-font-weight-bold);
        text-align: center;
        overflow-wrap: anywhere;
        overflow: hidden;
      }

      .taken-copy {
        display: grid;
        flex: 1;
        overflow-wrap: anywhere;
        font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      [data-taken-detail] {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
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
  @property({ type: Boolean }) offline = false;
  @state() private open: Dialog | null = null;

  @property({ attribute: false }) api?: TillApi;
  @property({ attribute: false }) operatorSession = 0;
  @property({ attribute: false }) revision: number | null = null;
  @state() private check?: LayoutWarnings;

  override willUpdate(changed: Map<PropertyKey, unknown>) {
    const old = changed.get("zone") as FloorZone | null;
    if (
      changed.has("api") ||
      changed.has("operatorSession") ||
      (old && old.id !== this.zone?.id) ||
      !this.canChangeToday ||
      this.offline
    ) {
      this.#close();
    }
  }

  get updating() {
    return this.check?.update && this.check.loading;
  }

  async checkLayout(update?: () => void) {
    if (!this.api || !this.zone) return;
    const check = new LayoutWarnings(this.api, this.zone.id, this.revision, update);
    this.check = check;
    const pending = check.read();
    this.dispatchEvent(new Event("layout-busy"));
    await pending;
    if (this.check !== check || !this.isConnected) return;
    this.requestUpdate();
    this.dispatchEvent(new Event("layout-busy"));
    if (!update) return;
    if (check.rows?.length === 0 && this.open === null) {
      this.check = undefined;
      update();
    } else this.open = "update";
  }

  #close() {
    const busy = this.updating;
    this.open = null;
    this.check = undefined;
    if (busy) this.dispatchEvent(new Event("layout-busy"));
  }

  #warnings() {
    const check = this.check;
    if (!check) return nothing;
    if (check.loading)
      return html`<div class="table-warning-bands">
        <wt-placeholder></wt-placeholder>
        <wt-placeholder></wt-placeholder>
      </div>`;
    if (!check.rows)
      return firstReadNotice(
        { failed: "seat.bookings_failed" },
        () => this.checkLayout(check.update),
        true,
      );
    return html`<div class="table-warning-bands">${check.rows.map(bookingWarning)}</div>`;
  }

  #emit(type: string, detail: object): void {
    this.#close();
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #cancel(): TemplateResult {
    return html`<wt-button
      slot="cancel"
      data-cancel
      variant="secondary"
      @click=${() => this.#close()}
    >
      ${t("action.cancel")}
    </wt-button>`;
  }

  #dialog(name: Dialog, heading: string, body: TemplateResult): TemplateResult {
    const fullScreen = name === "taken-off";
    return html`<wt-dialog
      ${trackDialog()}
      data-dialog=${name}
      ?full-screen=${fullScreen}
      .open=${this.open === name}
      .heading=${fullScreen ? "" : heading}
      aria-label=${fullScreen ? heading : nothing}
      @wt-back=${(event: Event) => void (event.currentTarget as WtDialog).requestClose("navigation")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (this.open === name) this.#close();
      }}
    >
      ${
        this.open !== name
          ? nothing
          : fullScreen
            ? html`<wt-full-screen-panel .bodyLabel=${heading}>
                <wt-top-bar
                  slot="header"
                  .heading=${heading}
                  .subtitle=${this.zone?.name ?? ""}
                  .backLabel=${t("action.back")}
                ></wt-top-bar>
                <div class="taken-rows">${body}</div>
              </wt-full-screen-panel>`
            : body
      }
    </wt-dialog>`;
  }

  #spares(): TemplateResult {
    const spares = inNameOrder(sparesOf(this.tables));
    const list =
      spares.length === 0
        ? emptyReadMessage(t("floor.no_spares"))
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
          </div>`;
    return html`${list} <wt-form-actions slot="footer">${this.#cancel()}</wt-form-actions>`;
  }

  #takenOffRows(): { table: TableState; name: string; shortName: string }[] {
    const takenOff = takenOffOf(this.tables);
    const joins = joinMembersById(takenOff);
    return takenOff
      .flatMap((table) => {
        const members = joins.get(table.today!.joinId ?? "");
        if (members === undefined)
          return [{ table, name: shownName(table), shortName: table.shortName }];
        if (members[0] !== table) return [];
        const name = groupName(members);
        return [{ table, name, shortName: tightName(table, joins, FLOOR_JOIN_SEPARATOR) }];
      })
      .sort((a, b) => inNumberOrder(a.name, b.name));
  }

  #takenOff(): TemplateResult {
    const rows = this.#takenOffRows();
    return rows.length === 0
      ? emptyReadMessage(t("floor.none_taken_off"))
      : html`<div class="rows">
          ${rows.map(({ table, name, shortName }) => {
            const seats = seatsFor(table);
            const takenOffAt = table.today?.takenOffAt;
            const detail = [
              seats === null ? null : countText(seats, "floor.seats", "floor.seats_one"),
              takenOffAt == null
                ? null
                : fill(t("floor.taken_off_at"), { time: clockTime(Date.parse(takenOffAt)) }),
            ]
              .filter((part) => part !== null)
              .join(" · ");
            return html`<div class="row taken-row" data-taken-off=${table.id}>
              <span class="taken-swatch" data-fill="free" aria-hidden="true">${shortName}</span>
              <span class="taken-copy">
                <span data-label>${name}</span>
                ${detail ? html`<span data-taken-detail>${detail}</span>` : nothing}
              </span>
              <wt-button
                data-put-back
                variant="secondary"
                @click=${() => this.#emit("zone-put-back", { tableId: table.id })}
                >${t("floor.put_back")}</wt-button
              >
            </div>`;
          })}
        </div>`;
  }

  #reset(zone: FloorZone): TemplateResult {
    return html`${this.#warnings()}
      <p data-reset-body>${t("floor.reset_body")}</p>
      <wt-form-actions slot="footer">
        ${this.#cancel()}
        <wt-button
          data-reset-confirm
          ?disabled=${this.check?.loading}
          variant="danger"
          @click=${() => this.#emit("zone-reset", { zoneId: zone.id, revision: this.check?.revision })}
        >
          ${t("floor.reset_confirm")}
        </wt-button>
      </wt-form-actions>`;
  }

  openPlanAction(action: Dialog): void {
    if (
      this.canChangeToday &&
      !this.offline &&
      this.zone &&
      (action !== "reset" || this.zone.layoutSetName !== null)
    ) {
      this.#close();
      this.open = action;
      if (action === "reset") void this.checkLayout();
    }
  }

  layoutLayer(): FloorMenuLayer | undefined {
    const zone = this.zone;
    if (!zone || !this.canChangeToday) return undefined;
    const setName = zone.layoutSetName;
    const row = (action: Dialog, label: string, value: string | number = "") => {
      const empty = value === 0;
      const disabled = empty || this.offline;
      return html`<button
        type="button"
        role="menuitem"
        data-row-choice
        data-menu-item=${action}
        ?disabled=${disabled}
        aria-disabled=${disabled ? "true" : nothing}
        @click=${() => this.openPlanAction(action)}
      >
        <wt-menu-row
          label=${label}
          .value=${empty ? t("floor.no_tables_in_layout") : value}
          .chevron=${!empty}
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
        <div role="group" aria-label=${heading}>
          ${row("spares", t("floor.add_spare"), sparesOf(this.tables).length)}
          ${row("taken-off", t("floor.taken_off_service"), this.#takenOffRows().length)}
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
      html`<wt-button
        icon=${icon}
        data-menu-item=${item}
        ?disabled=${this.offline}
        @click=${() => this.openPlanAction(item)}
        >${label}</wt-button
      >`;
    const heading = this.phone
      ? html`<p class="heading" data-menu-heading>
          ${t("floor.zone_menu_heading").replace("{zone}", () => zone.name)}
        </p>`
      : nothing;
    return html`${heading}${row("spares", t("floor.add_spare"), "menu-add")}
    ${row("taken-off", t("floor.taken_off_service"), "menu-open")}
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
    return html`${
      this.embedded
        ? nothing
        : html`<wt-row-actions label=${planned ? t("floor.zone_menu") : t("floor.view_menu")}>
            ${
              this.phone
                ? html`<wt-button
                    icon=${this.view === "map" ? "menu-list" : "menu-map"}
                    data-menu-item="view"
                    @click=${() => this.#emit("zone-toggle-view", {})}
                  >
                    ${this.view === "map" ? t("floor.view_list") : t("floor.view_map")}
                  </wt-button>`
                : nothing
            }
            ${this.#planRows()}
          </wt-row-actions>`
    }
    ${
      planned
        ? html`${this.#dialog("spares", t("floor.add_spare"), this.#spares())}
          ${this.#dialog("taken-off", t("floor.taken_off_service"), this.#takenOff())}
          ${this.#dialog(
            "update",
            t("floor.update_title").replace("{zone}", () => zone.name),
            html` ${this.#warnings()}
              <wt-form-actions slot="footer">
                ${this.#cancel()}
                <wt-button
                  data-update-confirm
                  variant="primary"
                  ?disabled=${this.check?.loading}
                  @click=${() => {
                    const update = this.check?.update;
                    this.#close();
                    update?.();
                  }}
                  >${t("floor.update_layout")}</wt-button
                >
              </wt-form-actions>`,
          )}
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
