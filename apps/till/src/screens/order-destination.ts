import { LitElement, html, css, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { formatMoney } from "@waitron/shared";
import { baseStyles, formMessage } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { fill, countText, currentLocale, t } from "../i18n/t.js";
import { newOrderItems } from "../state/new-order-count.js";
import { partyActionRow, tablePartyActionStyles } from "../widgets/table-party-actions.js";
import { pickableTables, tablePicker, tablePickerStyles } from "../widgets/table-picker.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { orderSheetPlacement } from "./table-action-panel-placement.js";
import { counterBillEdit } from "../state/bill-edit.js";
import { counterSaleLines } from "../state/counter-round.js";
import { shownName } from "../state/floor-today.js";
import { toDraftLineInput } from "../state/draft-lines.js";
import { lineProductName } from "../widgets/product-name.js";
import { tableWriteError } from "../state/refusal-errors.js";
import type { TillCounterPlacement, CounterPlacementOptions } from "./till-counter-placement.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

@customElement("till-order-destination")
export class OrderDestination extends LitElement {
  static override styles = [
    baseStyles,
    actionChoiceStyles,
    tablePartyActionStyles,
    tablePickerStyles,
    css`
      :host {
        display: contents;
      }
      wt-step-sheet::part(heading) {
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-lg);
        letter-spacing: normal;
        text-transform: none;
      }
      wt-step-sheet:not([modal])::part(rows) {
        padding-inline: var(--wt-space-4);
      }
      wt-step-sheet::part(layer) {
        clip-path: inset(0 var(--end) 0 var(--start));
      }
      wt-foot-button-bar {
        --wt-foot-actions-wrap: nowrap;
      }
      wt-foot-button-bar::part(footer) {
        padding-inline: 0;
        border: 0;
      }
      wt-button {
        flex: 1 1 0;
      }
      output {
        display: block;
        text-align: center;
        font-size: calc(2 * var(--wt-font-size-xl));
      }
      p {
        color: var(--wt-color-text-muted);
        margin: 0 var(--wt-space-1) var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) options!: CounterPlacementOptions;
  @property() counter?: string;
  @property({ attribute: false }) placement!: TillCounterPlacement;
  @property({ attribute: false }) seated!: (tableId: string, billId: string) => Promise<void>;
  @state() private table?: TableState;
  @state() private guests = "";
  @state() private refusal = "";
  @state() private floor?: { tables: TableState[]; zones: FloorZone[]; visit: number };
  @state() private query?: string;

  async open() {
    const o = this.options;
    const visit = o.store.loadGeneration;
    const api = o.api();
    if (o.placing() || o.refuseUnreadBasket(false) || o.refuseOverLimit(true)) return;
    o.setPlacing(true);
    try {
      const [tables, zones] = await Promise.all([api.getTablesState(), api.listZones()]);
      if (visit === o.store.loadGeneration && this.isConnected && o.store.unplaced) {
        this.table = undefined;
        this.query = undefined;
        this.floor = { tables, zones, visit };
      }
    } catch {
      if (visit === o.store.loadGeneration) o.say("place.error");
    } finally {
      o.setPlacing(false);
    }
  }

  async #seat(guestCount: number | null) {
    const o = this.options;
    if (!this.table || !this.floor || o.placing()) return;
    const tableId = this.table.id;
    const { store } = o;
    const { id, loadGeneration } = store;
    const session = o.operatorSession();
    const current = () =>
      !o.hasLeftCounterOrder(id, session) && loadGeneration === store.loadGeneration;
    const unlock = store.lockEdits();
    this.refusal = "";
    o.setPlacing(true);
    try {
      const lines = store.lines.map(toDraftLineInput);
      const saved = store.persisted
        ? await this.placement.syncIfDirty(
            id,
            counterSaleLines(store),
            [...store.lines],
            store.label,
          )
        : await this.placement.parkForPayment(session, loadGeneration);
      if (!current()) return;
      if (!saved) {
        this.floor = undefined;
        return;
      }
      const bill = await o.api().getFindBill(id);
      if (!current()) return;
      await o
        .api()
        .moveBill(
          id,
          { tableId },
          { partyId: null, otherPartyId: null, expectedEdits: [counterBillEdit(bill, id)] },
          { placement: { revision: store.revision, guestCount, lines } },
        );
    } catch (error) {
      if (!current()) return;
      const e = error as { code?: string; menuItemId?: string };
      const line = store.lines.find((l) => l.product.menuItemId === e.menuItemId);
      if (e.code === "service_zone.offer_not_allowed" && line)
        this.refusal = fill(t("floor.destination_missing"), {
          dish: lineProductName(line.product),
        });
      else if (e.code === "meal_end.already_issued") this.refusal = t("meal_end.ticket_found");
      else {
        this.floor = undefined;
        o.say(tableWriteError(error));
      }
      return;
    } finally {
      unlock();
      if (current()) o.setPlacing(false);
    }
    if (!current()) return;
    this.floor = undefined;
    o.clearBasket();
    await this.seated(tableId, id);
  }

  #guestStep() {
    const count = Number(this.guests);
    const busy = this.options.placing();
    const confirm = () => {
      if (count > 0) void this.#seat(count);
    };
    return html`<output aria-label=${t("seat.question")}>${this.guests || "0"}</output>
      <till-numeric-pad
        mode="pin"
        .value=${this.guests}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          const value = e.detail.value.replace(/^0+/, "");
          if (value.length <= 3) this.guests = value;
        }}
        @pad-enter=${confirm}
      ></till-numeric-pad>
      ${this.refusal ? formMessage(this.refusal) : nothing}
      <wt-foot-button-bar layout="row"
        ><wt-button variant="secondary" ?disabled=${busy} @click=${() => void this.#seat(null)}
          >${t("floor.destination_skip")}</wt-button
        >
        <wt-button variant="primary" ?disabled=${busy || !count} @click=${confirm}
          >${t("seat.confirm")}</wt-button
        ></wt-foot-button-bar
      >`;
  }

  override render() {
    const { store } = this.options;
    if (!this.floor || !store.unplaced || this.floor.visit !== store.loadGeneration) return nothing;
    const { tables, zones } = this.floor;
    const newOrder = { ownZoneId: this.options.counterZone(), query: this.query ?? "" };
    const free = pickableTables(tables, zones, newOrder).length;
    const picking = this.query !== undefined;
    const search = t("floor.destination_search");
    const insets = this.options.insets();
    return html`<wt-step-sheet
      ${trackDialog()}
      open
      .modal=${!insets.start}
      heading-back
      .busy=${this.options.placing()}
      .heading=${this.table ? `${shownName(this.table)} · ${t("seat.guest_count")}` : t(picking ? "floor.destination_table" : "floor.destination_heading")}
      .backLabel=${picking ? t("action.back") : ""}
      style=${styleMap({ ...orderSheetPlacement(insets), "--start": insets.start + "px", "--end": insets.end + "px" })}
      @wt-step-sheet-dismiss=${() => (this.floor = undefined)}
      @wt-step-sheet-back=${() => {
        if (this.table) this.table = undefined;
        else this.query = undefined;
      }}
    >
      ${
        this.table
          ? this.#guestStep()
          : picking
            ? html`<wt-input
                  type="search"
                  variant="outlined"
                  hide-label
                  label=${search}
                  placeholder=${search}
                  clear-label=${t("menu.clear_search")}
                  .value=${this.query}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => (this.query = e.detail.value)}
                ></wt-input>
                ${tablePicker(
                  tables,
                  (table) => {
                    this.guests = "";
                    this.refusal = "";
                    this.table = table;
                  },
                  { zones, newOrder, empty: t("floor.booking_no_tables") },
                )}`
            : html`<p>
                  ${countText(newOrderItems(store.lines), "table.move_dishes_count", "table.move_dishes_count_one")}
                  · ${formatMoney(store.total, currentLocale())}
                </p>
                ${partyActionRow("table", "floor.destination_table", countText(free, "floor.home_free_count", "floor.home_free_one"), () => (this.query = ""))}
                ${
                  this.counter
                    ? partyActionRow("name", "floor.destination_name", this.counter, () => {
                        this.floor = undefined;
                        void this.placement.place();
                      })
                    : nothing
                }`
      }
    </wt-step-sheet>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-order-destination": OrderDestination;
  }
}
