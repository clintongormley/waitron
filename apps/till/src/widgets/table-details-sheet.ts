import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { decimal, isZeroDecimal } from "@waitron/shared";
import type { PartyAllergyRead } from "@waitron/module";
import type { TillApi } from "../api/client.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import type { UnsentDraft } from "../api/drafts-api.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { FloorPartyAction } from "../state/floor-job-actions.js";
import { seatsFor } from "../state/floor-map.js";
import { type SheetAction, sheetActions, shownUnder } from "../state/floor-today.js";
import { billRequestOf } from "../state/table-signals.js";
import {
  type FloorMenuPrimary,
  floorTableHeader,
  floorTableMenuPrimary,
  floorTableMenuStyles,
} from "./floor-table-menu.js";

import { unsentDescription } from "../state/unsent-description.js";
import {
  allergySummary,
  billRequestRow,
  finishTableButton,
  kitchenNoteActionRow,
  partyActionRow,
  tableActionIcon,
  tablePartyActionStyles,
} from "./table-party-actions.js";

export function unsentText(draft: UnsentDraft, personId = ""): string {
  const { billNumber } = draft;
  const bill =
    billNumber === null
      ? t("floor.unsent_bill_unnumbered")
      : t("floor.unsent_bill").replace("{n}", String(billNumber));
  return `${bill} · ${unsentDescription(draft, personId)}`;
}

/** Nothing of the party is left to pay, and no tab is open that could still take a round. */
export function partyPaid(table: TableState): boolean {
  return (
    table.party !== null && !table.hasOpenTab && isZeroDecimal(decimal(table.party.outstanding))
  );
}

export function paidWords(table: TableState): string {
  return table.hasDeferredBill === true ? t("floor.deferred") : t("floor.paid");
}

const MENU_ACTION_LABELS = {
  "join-with": "table.action_join",
  "split-off": "floor.split_tables",
  seats: "floor.seats_label",
  rename: "floor.rename_label",
  rotate: "floor.rotate",
  back: "floor.back_to_saved",
  "take-off": "floor.menu_take_off",
} as const satisfies Record<SheetAction, StringKey>;
const MENU_ACTIONS = Object.keys(MENU_ACTION_LABELS) as SheetAction[];

const tableMenuBodyStyles = css`
  .lines {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  [data-unsent] {
    overflow-wrap: anywhere;
  }

  .saved-name {
    margin: 0 0 var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }
`;

function tableMenuDetails(
  table: TableState,
  savedName: string | null,
  personId: string,
): TemplateResult | typeof nothing {
  const party = table.party;
  const lines: TemplateResult[] = [];
  for (const draft of party?.unsentDrafts ?? [])
    lines.push(html`<li data-unsent>${unsentText(draft, personId)}</li>`);
  if (lines.length === 0 && savedName === null) return nothing;
  return html`${
    savedName === null
      ? nothing
      : html`<p class="saved-name" data-saved-name>
          ${t("floor.saved_as").replace("{name}", () => savedName)}
        </p>`
  }
  ${
    lines.length === 0
      ? nothing
      : html`<ul class="lines">
          ${lines}
        </ul>`
  }`;
}

@customElement("till-table-details-sheet")
export class TillTableDetailsSheet extends LitElement {
  static override styles = [
    baseStyles,
    floorTableMenuStyles,
    tablePartyActionStyles,
    actionChoiceStyles,
    tableMenuBodyStyles,
    // Out of the floor's column, which would otherwise give up a gap to it while it is open.
    css`
      :host {
        position: absolute;
      }
    `,
  ];

  /** `null` keeps the dialog closed. */
  @property({ attribute: false }) table: TableState | null = null;
  /** The caller supplies the table, merge or party heading. */
  @property() heading = "";
  /** The table's saved name, said under a heading that is a name for today; null says nothing. */
  @property({ attribute: false }) savedName: string | null = null;
  @property({ attribute: false }) now?: number;
  @property({ attribute: false }) moveBooking?: () => void;
  @property({ attribute: false }) reviewOrder?: () => void;
  @property({ attribute: false }) allowOrders?: () => void;
  @property({ type: Boolean }) actions = false;

  @property({ attribute: false }) group?: readonly TableState[];
  @property({ attribute: false }) tables: readonly TableState[] = [];
  /** False leaves Join with… out. */
  @property({ attribute: false }) offersJoinWith = true;
  /** The device's profile allows `take-orders`, so a warning can be answered. */
  @property({ attribute: false }) canAnswerWarnings = false;
  @property({ attribute: false }) answeringWarnings: ReadonlySet<string> = new Set();
  @property({ attribute: false }) primary?: FloorMenuPrimary;
  @property({ attribute: false }) moveDelivery?: (table: TableState) => void;

  @property({ attribute: false }) api?: TillApi;
  @property({ attribute: false }) personId = "";
  @property({ attribute: false }) billBusy = false;
  @property({ attribute: false }) choosePartyAction?: (
    action: FloorPartyAction,
    partyId: string,
  ) => void;
  @property({ attribute: false }) requestPartyBill?: (
    party: TableParty,
    requested: boolean,
  ) => void;

  #allergyRead?: { api: TillApi; partyId: string; abort: AbortController };
  #allergy: PartyAllergyRead | null = null;

  #actionsParty(): TableParty | null {
    const party = this.table?.party;
    if (!this.actions || this.primary?.label !== "floor.menu_open") return null;
    return party?.state === "open" ? party : null;
  }

  override willUpdate(): void {
    const party = this.#actionsParty();
    const api = this.api;
    if (this.#allergyRead?.partyId === party?.id && this.#allergyRead?.api === api) return;
    this.#stopAllergyRead();
    if (party !== null && api !== undefined) void this.#readAllergy(api, party.id);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stopAllergyRead();
  }

  #stopAllergyRead(): void {
    this.#allergyRead?.abort.abort();
    this.#allergyRead = undefined;
    this.#allergy = null;
  }

  async #readAllergy(api: TillApi, partyId: string): Promise<void> {
    const abort = new AbortController();
    this.#allergyRead = { api, partyId, abort };
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS, abort.signal);
    try {
      const view = await api.readPartyAllergy(partyId, { signal });
      if (!signal.aborted && view.partyId === partyId) {
        this.#allergy = view;
        this.requestUpdate();
      }
    } catch {
      // Keep using the floor's allergy flag if this read fails.
    } finally {
      done();
    }
  }

  get open(): boolean {
    return this.table !== null;
  }

  protected override async firstUpdated(): Promise<void> {
    const menu = this.renderRoot.querySelector("wt-row-actions");
    if (menu === null) return;
    await menu.updateComplete;
    // Let the release that opened the sheet finish before its popover can light-dismiss.
    await new Promise(requestAnimationFrame);
    menu.show();
  }

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #todayAction(table: TableState, action: SheetAction): void {
    this.#emit("today-action", { action, tableId: table.id });
    if (action !== "rotate") this.#emit("details-close");
  }

  #offeredTodayActions(table: TableState): SheetAction[] {
    const occupied = table.party !== null || table.hasOpenTab;
    return this.actions
      ? sheetActions(table, this.tables).filter(
          (action) =>
            (this.offersJoinWith || action !== "join-with") &&
            (!occupied || action === "join-with" || action === "split-off") &&
            (action !== "back" || table.today?.movedFromSaved === true),
        )
      : [];
  }

  #todayActions(
    table: TableState,
    offered: readonly SheetAction[],
  ): TemplateResult | typeof nothing {
    if (offered.length === 0) return nothing;
    const actions = MENU_ACTIONS.filter((action) => offered.includes(action));
    return html`${actions.map(
      (action) =>
        html`<button
          type="button"
          data-today-action=${action}
          ?data-keep-open=${action === "rotate"}
          @click=${() => this.#todayAction(table, action)}
        >
          <wt-menu-row
            label=${t(MENU_ACTION_LABELS[action])}
            .value=${(action === "seats" ? seatsFor(table) : action === "rename" ? shownUnder(table) : null) ?? ""}
            chevron
            >${action === "join-with" && table.party !== null ? tableActionIcon("table.action_join") : nothing}</wt-menu-row
          >
        </button>`,
    )}`;
  }

  #partyActions(
    table: TableState,
    party: TableParty,
    choose: (action: FloorPartyAction) => void,
    offersLayoutJoin: boolean,
  ) {
    const allergy =
      this.#allergy === null && table.hasAllergy
        ? t("floor.allergy")
        : allergySummary(this.#allergy);
    const row = (action: FloorPartyAction, key: StringKey, value: string | number | null = null) =>
      partyActionRow(action, key, value, () => choose(action), this.billBusy);
    const requested = billRequestOf(this.tables, party.id) !== undefined;
    return html`<div data-keep-open>
      ${row("allergy", "allergy.title", allergy)}
      ${kitchenNoteActionRow(party.kitchenNote.note, (_, action) => choose(action), this.billBusy)}
      ${row("guests", "table.action_guests", party.guestCount)}
      ${row("name", "table.action_name", party.name)}
      ${party.multipleBookings ? nothing : row("booking", "found_booking.title", party.bookingName)}
      ${billRequestRow(requested, this.billBusy, (_, checked) => this.requestPartyBill?.(party, checked), true)}
      ${row("move", "table.action_move_to_table")}
      ${offersLayoutJoin ? nothing : row("join", "table.action_join")}
    </div>`;
  }

  override render() {
    const table = this.table;
    if (table === null) return nothing;
    const group = this.group ?? [table];
    const delivery = table.movableDeliveries?.length
      ? table
      : group.find((member) => member.movableDeliveries?.length);
    const heading = this.heading;
    const party = this.#actionsParty();
    const now = this.now ?? Date.now();
    const details = tableMenuDetails(table, this.savedName, this.personId);
    const choose = (action: FloorPartyAction) => {
      if (party === null) return;
      this.#emit("details-close");
      this.choosePartyAction?.(action, party.id);
    };
    const offeredToday = this.#offeredTodayActions(table);
    const todayActions = this.#todayActions(table, offeredToday);
    return html`<wt-row-actions
      class="floor-table-menu"
      ?data-occupied=${table.party !== null}
      bottom-sheet
      ?focus-sheet=${table.party !== null}
      panel
      sheet-label=${heading}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        event.stopPropagation();
        if (!event.detail.open && this.isConnected) this.#emit("details-close");
      }}
    >
      ${floorTableHeader(
        table,
        heading,
        now,
        details,
        group,
        group.length > 1 ? this.primary?.clearing : undefined,
        this.canAnswerWarnings,
        this.answeringWarnings,
      )}
      ${
        this.reviewOrder
          ? html`<button type="button" data-row-choice @click=${this.reviewOrder}>
              <wt-menu-row label=${t("table.review_after_take_over")} chevron></wt-menu-row>
            </button>`
          : nothing
      }
      ${floorTableMenuPrimary(this.primary, () => this.#emit("details-close"))}
      ${
        this.allowOrders
          ? html`<button type="button" data-row-choice @click=${this.allowOrders}>
              <wt-menu-row label=${t("table.allow_orders")}
                >${table.party !== null ? tableActionIcon("table.allow_orders") : nothing}</wt-menu-row
              >
            </button>`
          : nothing
      }
      ${
        this.moveBooking
          ? html`<button type="button" data-row-choice @click=${this.moveBooking}>
              <wt-menu-row label=${t("floor.move_booking")} chevron></wt-menu-row>
            </button>`
          : nothing
      }
      ${
        this.moveDelivery && delivery
          ? html`<button
              type="button"
              data-move-delivery
              @click=${() => {
                this.#emit("details-close");
                this.moveDelivery?.(delivery);
              }}
            >
              <wt-menu-row label=${t("floor.move_delivery")} chevron></wt-menu-row>
            </button>`
          : nothing
      }
      ${party === null ? nothing : this.#partyActions(table, party, choose, offeredToday.includes("join-with"))}
      ${todayActions}
      ${party === null ? nothing : html`<div class="table-menu-finish" data-keep-open>${finishTableButton(() => choose("finish"), this.billBusy)}</div>`}
    </wt-row-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-table-details-sheet": TillTableDetailsSheet;
  }
}
