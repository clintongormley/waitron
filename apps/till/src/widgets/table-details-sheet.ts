import { LitElement, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, renderFloorChips } from "@waitron/ui";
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
import { mapLook, readyText } from "../state/floor-look.js";
import { seatsFor } from "../state/floor-map.js";
import { type SheetAction, sheetActions, shownUnder } from "../state/floor-today.js";
import { fireWarningWords, reminderDueAt } from "../state/release-reminder.js";
import { byPrecedence } from "../state/table-precedence.js";
import { billRequestOf, signalOf, tableWarning } from "../state/table-signals.js";
import { chipState, signalChipStyles, signalChips } from "./signal-chips.js";
import { showsTableWarningBand } from "./table-status.js";
import {
  type FloorMenuPrimary,
  floorMenuHeading,
  floorTableHeader,
  floorTableMenuPrimary,
  floorTableMenuStyles,
  readFloorTableOwes,
  type PendingFloorDraftSave,
} from "./floor-table-menu.js";

import { unsentDescription } from "../state/unsent-description.js";
import {
  allergySummary,
  billRequestRow,
  finishTableButton,
  kitchenNoteActionRow,
  partyActionRow,
  tablePartyActionStyles,
} from "./table-party-actions.js";

export function unsentText(
  { billNumber, ownerId, ownerName, lineCount }: UnsentDraft,
  personId = "",
): string {
  const bill =
    billNumber === null
      ? t("floor.unsent_bill_unnumbered")
      : t("floor.unsent_bill").replace("{n}", String(billNumber));
  return `${bill} · ${unsentDescription({ ownerId, ownerName, lineCount }, personId)}`;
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

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  [data-unsent] {
    overflow-wrap: anywhere;
  }

  .lines + .chips {
    margin-top: var(--wt-space-2);
  }

  .saved-name {
    margin: 0 0 var(--wt-space-2);
    color: var(--wt-color-text-muted);
  }

  .fire-due {
    font-weight: var(--wt-font-weight-bold);
  }
`;

export const tableMenuDetailsStyles = [signalChipStyles, tableMenuBodyStyles];

interface TableMenuDetailsOptions {
  now: number;
  savedName: string | null;
  showBillRequestChip: boolean;
  personId: string;
}

export function tableMenuDetails(
  table: TableState,
  { now, savedName, showBillRequestChip, personId }: TableMenuDetailsOptions,
): TemplateResult | typeof nothing {
  const party = table.party;
  const look = party === null ? undefined : mapLook([table], now);
  const leadingBand = look !== undefined && showsTableWarningBand(look.fill) ? look.top : undefined;
  const chips = byPrecedence(
    signalChips(table.signals, { now }).filter(
      (chip) =>
        (party === null || chip.key !== "table-warning") &&
        (chip.key !== "long-wait" || chipState(chip, table.signals) !== leadingBand) &&
        (showBillRequestChip || chip.key !== "bill-requested"),
    ),
    (chip) => chipState(chip, table.signals),
  );
  const lines: TemplateResult[] = [];
  const kitchen = kitchenProgress(table);
  if (kitchen !== "") lines.push(html`<li data-kitchen>${kitchen}</li>`);
  for (const draft of party?.unsentDrafts ?? [])
    lines.push(html`<li data-unsent>${unsentText(draft, personId)}</li>`);
  if (reminderDueAt(party?.reminder) <= now)
    lines.push(html`<li class="fire-due" data-fire-due>${fireWarningWords(party?.reminder)}</li>`);
  if (table.nextReservation !== null)
    lines.push(html`<li data-reserved>${t("floor.reserved")} ${table.nextReservation.time}</li>`);
  if (table.pendingDeliveries > 0)
    lines.push(
      html`<li data-delivery>${table.pendingDeliveries} ${t("floor.pending_delivery")}</li>`,
    );
  if (lines.length === 0 && chips.length === 0 && savedName === null) return nothing;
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
  }
  ${chips.length === 0 ? nothing : html`<div class="chips">${renderFloorChips(chips)}</div>`}`;
}

@customElement("till-table-details-sheet")
export class TillTableDetailsSheet extends LitElement {
  static override styles = [
    baseStyles,
    floorTableMenuStyles,
    tablePartyActionStyles,
    actionChoiceStyles,
    ...tableMenuDetailsStyles,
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
  /** Injectable clock for Time to fire; unset reads `Date.now()` on each render. */
  @property({ attribute: false }) now?: number;
  @property({ type: Boolean }) actions = false;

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
  @property({ attribute: false }) pendingDraftSave?: PendingFloorDraftSave;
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
  #amountRead?: { api: TillApi; party: TableParty; draftKey: string; abort: AbortController };
  #outstanding?: string;

  #actionsParty(): TableParty | null {
    const party = this.table?.party;
    if (!this.actions || this.primary?.label !== "floor.menu_open") return null;
    return party?.state === "open" ? party : null;
  }

  override willUpdate(): void {
    this.#followAmount();
    const party = this.#actionsParty();
    const api = this.api;
    if (this.#allergyRead?.partyId === party?.id && this.#allergyRead?.api === api) return;
    this.#stopAllergyRead();
    if (party !== null && api !== undefined) void this.#readAllergy(api, party.id);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stopAllergyRead();
    this.#clearAmount();
  }

  #clearAmount(): void {
    this.#amountRead?.abort.abort();
    this.#amountRead = undefined;
    this.#outstanding = undefined;
  }

  #followAmount(): void {
    const party = this.table?.party;
    const api = this.api;
    if (party == null || api === undefined) {
      this.#clearAmount();
      return;
    }
    const draftKey = party.unsentDrafts
      .map(({ billId, savedAt, lineCount }) => `${billId}/${savedAt}/${lineCount}`)
      .sort()
      .join(",");
    const current = this.#amountRead;
    if (
      current?.api === api &&
      current.party.id === party.id &&
      current.party.outstanding === party.outstanding &&
      current.party.billCount === party.billCount &&
      current.draftKey === draftKey
    )
      return;
    this.#clearAmount();
    const abort = new AbortController();
    this.#amountRead = { api, party, draftKey, abort };
    void this.#readAmount(api, party, abort.signal);
  }

  async #readAmount(api: TillApi, party: TableParty, signal: AbortSignal): Promise<void> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS, signal);
    try {
      const save = this.pendingDraftSave?.(party.id);
      if ((await save) === false || limit.signal.aborted) return;
      const outstanding = await readFloorTableOwes(api, party, save !== undefined, limit.signal);
      if (!limit.signal.aborted) {
        this.#outstanding = outstanding;
        this.requestUpdate();
      }
    } catch {
      // A refused read leaves the Floor’s saved figure visible.
    } finally {
      limit.done();
    }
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
          ></wt-menu-row>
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
      ${billRequestRow(requested, this.billBusy, (_, checked) => this.requestPartyBill?.(party, checked), true)}
      ${row("move", "table.action_move_to_table")}
      ${offersLayoutJoin ? nothing : row("join", "table.action_join")}
    </div>`;
  }

  override render() {
    const table = this.table;
    if (table === null) return nothing;
    const heading = floorMenuHeading(table, this.heading);
    const party = this.#actionsParty();
    const now = this.now ?? Date.now();
    const details = tableMenuDetails(table, {
      now,
      savedName: this.savedName,
      showBillRequestChip: party === null,
      personId: this.personId,
    });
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
      ?focus-sheet=${this.canAnswerWarnings && table.party !== null && tableWarning(table.signals) !== undefined}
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
        this.#outstanding,
        this.canAnswerWarnings,
        this.answeringWarnings,
      )}
      ${floorTableMenuPrimary(this.primary, () => this.#emit("details-close"))}
      ${
        this.moveDelivery && table.movableDeliveries?.length
          ? html`<button
              type="button"
              data-move-delivery
              @click=${() => {
                this.#emit("details-close");
                this.moveDelivery?.(table);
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
