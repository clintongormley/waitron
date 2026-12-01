import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, renderFloorChips } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { decimal, formatMoney, isZeroDecimal } from "@waitron/shared";
import type { PartyAllergyRead } from "@waitron/module";
import type { TillApi } from "../api/client.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import type { UnsentDraft } from "../api/drafts-api.js";
import type { StringKey } from "../i18n/strings.js";
import { countText, currentLocale, named, t } from "../i18n/t.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { FloorPartyAction } from "../state/floor-job-actions.js";
import { readyText } from "../state/floor-look.js";
import { seatsFor } from "../state/floor-map.js";
import { type SheetAction, sheetActions, shownUnder } from "../state/floor-today.js";
import { fireWarningWords, reminderDueAt } from "../state/release-reminder.js";
import { byPrecedence } from "../state/table-precedence.js";
import { billRequestOf, signalOf, tableWarning } from "../state/table-signals.js";
import { chipState, signalChipStyles, signalChips } from "./signal-chips.js";
import { snoozeWarningDetail, warningChip, stepChipStyles } from "./step-chip.js";
import { trackDialog } from "./track-dialog.js";
import {
  type FloorMenuPrimary,
  floorMenuHeading,
  floorTableHeader,
  floorTableMenuPrimary,
  floorTableMenuStyles,
} from "./floor-table-menu.js";

import {
  allergySummary,
  billRequestRow,
  finishTableButton,
  partyActionRow,
  tablePartyActionStyles,
} from "./table-party-actions.js";

export function unsentText({ billNumber, ownerName, lineCount }: UnsentDraft): string {
  const bill =
    billNumber === null
      ? t("floor.unsent_bill_unnumbered")
      : t("floor.unsent_bill").replace("{n}", String(billNumber));
  return `${bill} · ${named(
    ownerName,
    countText(lineCount, "floor.unsent_owner", "floor.unsent_owner_one"),
    countText(lineCount, "floor.unsent", "floor.unsent_one"),
  )}`;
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

/** A station's ready chip replaces the summary's ready count, so each dish appears once. */
function kitchenProgress(table: TableState): string {
  const ready = signalOf(table.signals, "ready") === undefined ? table.readyToServe : 0;
  return [
    [
      table.pendingToServe - table.readyToServe,
      (n: number) => `${n} ${t("floor.to_serve")}`,
    ] as const,
    [ready, readyText] as const,
  ]
    .filter(([count]) => count > 0)
    .map(([count, words]) => words(count))
    .join(" · ");
}

const ACTION_LABELS = {
  "join-with": "floor.join_with",
  "split-off": "floor.split_tables",
  rotate: "floor.rotate",
  seats: "floor.change_seats",
  rename: "floor.rename",
  back: "floor.back_to_saved",
  "take-off": "floor.take_off",
} as const satisfies Record<SheetAction, string>;

const MENU_ACTION_LABELS = {
  "join-with": "table.action_join",
  "split-off": ACTION_LABELS["split-off"],
  seats: "floor.seats_label",
  rename: "floor.rename_label",
  rotate: ACTION_LABELS.rotate,
  back: ACTION_LABELS.back,
  "take-off": "floor.menu_take_off",
} as const;
const MENU_ACTIONS = Object.keys(MENU_ACTION_LABELS) as SheetAction[];

/**
 * Everything the floor knows about one table, in a dialog. It saves nothing.
 *
 * `details-close` (no detail) asks the holder to close it; it is sent on Close, on Escape and after
 * Mark cleared, never when the holder closed it by taking its table away. With `actions`, it
 * offers today's changes for the table: each sends `today-action` `{ action, tableId }`, then
 * `details-close`, except Rotate, which leaves it open to be pressed again. An allowed Snooze sends the displayed warning occurrence.
 */
@customElement("till-table-details-sheet")
export class TillTableDetailsSheet extends LitElement {
  static override styles = [
    baseStyles,
    signalChipStyles,
    stepChipStyles,
    floorTableMenuStyles,
    tablePartyActionStyles,
    actionChoiceStyles,
    css`
      .lines {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }

      [data-unsent] {
        overflow-wrap: anywhere;
      }

      .lines + .chips,
      .lines + .step,
      .step + .chips {
        margin-top: var(--wt-space-2);
      }

      .today-actions {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin-top: var(--wt-space-3);
      }

      .saved-name {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text-muted);
      }

      .fire-due {
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  /** `null` keeps the dialog closed. */
  @property({ attribute: false }) table: TableState | null = null;
  /** The caller supplies the table, merge or party heading. */
  @property() heading = "";
  /** The table's saved name, said under a heading that is a name for today; null says nothing. */
  @property({ attribute: false }) savedName: string | null = null;
  /** Injectable clock for Time to fire; unset reads `Date.now()` on each render. */
  @property({ attribute: false }) now?: number;
  /** Today's changes are offered on the floor only; the order screen's status pin leaves this off. */
  @property({ type: Boolean }) actions = false;

  @property({ attribute: false }) tables: readonly TableState[] = [];
  /** False leaves Join with… out. */
  @property({ attribute: false }) offersJoinWith = true;
  /** The device's profile allows `take-orders`, so a warning can be snoozed. */
  @property({ attribute: false }) canSnoozeWarnings = false;
  @property({ type: Boolean }) floorMenu = false;
  @property({ attribute: false }) primary?: FloorMenuPrimary;

  @property({ attribute: false }) api?: TillApi;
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
    if (!this.floorMenu || !this.actions || this.primary?.label !== "floor.menu_open") return null;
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

  #closed(event: Event): void {
    event.stopPropagation();
    if (this.table !== null) this.#emit("details-close");
  }

  #markCleared(table: TableState): void {
    this.#emit("mark-cleared", { tableId: table.id });
    this.#emit("details-close");
  }

  #todayAction(table: TableState, action: SheetAction): void {
    this.#emit("today-action", { action, tableId: table.id });
    if (action !== "rotate") this.#emit("details-close");
  }

  #todayActions(table: TableState): TemplateResult | typeof nothing {
    const occupied = table.party !== null || table.hasOpenTab;
    const offered = this.actions
      ? sheetActions(table).filter(
          (action) =>
            (this.offersJoinWith || action !== "join-with") &&
            (!this.floorMenu || !occupied || action === "join-with" || action === "split-off") &&
            (!this.floorMenu || action !== "back" || table.today?.movedFromSaved === true),
        )
      : [];
    if (offered.length === 0) return nothing;
    if (this.floorMenu)
      return html`${MENU_ACTIONS.filter((action) => offered.includes(action)).map(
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
              divider
            ></wt-menu-row>
          </button>`,
      )}`;
    return html`<div class="today-actions">
      ${offered.map(
        (action) =>
          html`<wt-button
            data-today-action=${action}
            variant="secondary"
            @click=${() => this.#todayAction(table, action)}
          >
            ${t(ACTION_LABELS[action])}
          </wt-button>`,
      )}
    </div>`;
  }

  #lines(table: TableState, chipCount: number): TemplateResult[] {
    const party = table.party;
    const lines: TemplateResult[] = [];
    if (party !== null && !this.floorMenu) {
      if (party.name !== null && party.name !== this.heading)
        lines.push(html`<li data-party-name>${party.name}</li>`);
      if (party.guestCount !== null)
        lines.push(html`<li data-guests>${t("floor.guests")}: ${party.guestCount}</li>`);
      lines.push(
        partyPaid(table)
          ? html`<li data-paid>${paidWords(table)}</li>`
          : html`<li data-owed>
              ${
                isZeroDecimal(decimal(party.outstanding))
                  ? t("floor.nothing_owed")
                  : t("floor.details_owed").replace("{amount}", () =>
                      formatMoney(party.outstanding, currentLocale()),
                    )
              }
            </li>`,
      );
      if (party.billCount > 1)
        lines.push(html`<li data-bills>${t("floor.bills")}: ${party.billCount}</li>`);
    }
    const kitchen = kitchenProgress(table);
    if (kitchen !== "") lines.push(html`<li data-kitchen>${kitchen}</li>`);
    for (const draft of party?.unsentDrafts ?? [])
      lines.push(html`<li data-unsent>${unsentText(draft)}</li>`);
    if (reminderDueAt(party?.reminder) <= (this.now ?? Date.now()))
      lines.push(
        html`<li class="fire-due" data-fire-due>${fireWarningWords(party?.reminder)}</li>`,
      );
    if (table.nextReservation !== null)
      lines.push(html`<li data-reserved>${t("floor.reserved")} ${table.nextReservation.time}</li>`);
    if (table.pendingDeliveries > 0)
      lines.push(
        html`<li data-delivery>${table.pendingDeliveries} ${t("floor.pending_delivery")}</li>`,
      );
    if (table.condition === "needs_clearing" && !this.floorMenu)
      lines.push(html`<li data-needs-clearing>${t("floor.needs_clearing")}</li>`);
    if (lines.length === 0 && chipCount === 0 && !this.floorMenu)
      lines.push(html`<li data-free>${t("floor.free")}</li>`);
    return lines;
  }

  #body(table: TableState, showBillRequestChip = true): TemplateResult | typeof nothing {
    const seats = seatsFor(table);
    const now = this.now ?? Date.now();
    const party = table.party;
    const warning =
      this.canSnoozeWarnings && party !== null ? tableWarning(table.signals) : undefined;
    const chips = byPrecedence(
      signalChips(table.signals, { now }).filter(
        (chip) =>
          (warning === undefined || chip.key !== "table-warning") &&
          (showBillRequestChip || chip.key !== "bill-requested"),
      ),
      (chip) => chipState(chip, table.signals),
    );
    const lines = this.#lines(table, chips.length + (warning === undefined ? 0 : 1));
    if (seats !== null && !this.floorMenu)
      lines.unshift(
        html`<li data-seats>${countText(seats, "floor.seats", "floor.seats_one")}</li>`,
      );
    if (
      lines.length === 0 &&
      warning === undefined &&
      chips.length === 0 &&
      this.savedName === null
    )
      return nothing;
    return html`${
      this.savedName === null
        ? nothing
        : html`<p class="saved-name" data-saved-name>
            ${t("floor.saved_as").replace("{name}", () => this.savedName!)}
          </p>`
    }
    ${
      lines.length === 0
        ? nothing
        : html`<ul class="lines">
            ${lines}
          </ul>`
    }
    ${
      warning === undefined
        ? nothing
        : html`<div class="step">
            ${warningChip(warning, now, () => this.#emit("table-warning-snooze", snoozeWarningDetail(table, warning)))}
          </div>`
    }
    ${chips.length === 0 ? nothing : html`<div class="chips">${renderFloorChips(chips)}</div>`}`;
  }

  #dialogFooter(table: TableState): TemplateResult {
    return html` <wt-button
        slot="footer"
        data-details-close
        variant="secondary"
        @click=${() => this.#emit("details-close")}
      >
        ${t("floor.details_close")}
      </wt-button>
      ${
        table.condition === "needs_clearing"
          ? html`<wt-button
              slot="footer"
              data-mark-cleared
              variant="primary"
              @click=${() => this.#markCleared(table)}
            >
              ${t("floor.mark_cleared")}
            </wt-button>`
          : nothing
      }`;
  }

  #partyActions(table: TableState, party: TableParty, choose: (action: FloorPartyAction) => void) {
    const allergy =
      this.#allergy === null && table.hasAllergy
        ? t("floor.allergy")
        : allergySummary(this.#allergy);
    const row = (action: FloorPartyAction, key: StringKey, value: string | number | null = null) =>
      partyActionRow(action, key, value, () => choose(action), true, this.billBusy);
    const requested = billRequestOf(this.tables, party.id) !== undefined;
    return html`<div class="table-menu-party-actions" data-keep-open>
      ${row("allergy", "allergy.title", allergy)}
      ${row("guests", "table.action_guests", party.guestCount)}
      ${row("name", "table.action_name", party.name)}
      ${billRequestRow(requested, this.billBusy, (_, checked) => this.requestPartyBill?.(party, checked), true)}
      ${row("move", "table.action_move_to_table")}
    </div>`;
  }

  override render() {
    const table = this.table;
    if (this.floorMenu && table !== null) {
      const heading = floorMenuHeading(table, this.heading);
      const party = this.#actionsParty();
      const choose = (action: FloorPartyAction) => {
        if (party === null) return;
        this.#emit("details-close");
        this.choosePartyAction?.(action, party.id);
      };
      return html`<wt-row-actions
        class="floor-table-menu"
        bottom-sheet
        sheet-variant="menu"
        panel
        sheet-label=${heading}
        @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
          event.stopPropagation();
          if (!event.detail.open && this.isConnected) this.#emit("details-close");
        }}
      >
        ${floorTableHeader(table, heading, this.now ?? Date.now(), this.#body(table, party === null))}
        ${floorTableMenuPrimary(this.primary, () => this.#emit("details-close"))}
        ${party === null ? nothing : this.#partyActions(table, party, choose)}
        ${this.#todayActions(table)}
        ${party === null ? nothing : html`<div data-keep-open>${finishTableButton(() => choose("finish"), this.billBusy)}</div>`}
      </wt-row-actions>`;
    }
    return html`<wt-dialog
      ${trackDialog()}
      .open=${table !== null}
      .heading=${this.heading}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      ${table === null ? nothing : html`${this.#body(table)} ${this.#todayActions(table)} ${this.#dialogFooter(table)}`}
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-table-details-sheet": TillTableDetailsSheet;
  }
}
