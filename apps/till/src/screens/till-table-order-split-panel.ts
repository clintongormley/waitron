import { html, nothing, type TemplateResult } from "lit";
import { conjunctionList, MAX_GUEST_COUNT, type PlacedDish } from "@waitron/shared";
import { focusFirstInvalid, formMessage } from "@waitron/ui";
import type { SplitSources } from "../api/drafts-api.js";
import type { PartyBill, TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { billLabel, billNumberLabel } from "../state/bill-state.js";
import { detailsHeading, shownName as shownTableName } from "../state/floor-today.js";
import { sameBillPicks, samePicks } from "../state/portion-selection.js";
import {
  heldSelected,
  nothingStays,
  rowsOf,
  splitSourcesFrom,
  tidySplit,
  toSelection,
  type SplitPicks,
  type SplitSource,
} from "../state/split-selection.js";
import { deepestFocus, hostsBetween, submitCountOnEnter } from "../widgets/count-row.js";
import { guestsStepper, parseGuestCount } from "../widgets/guest-count.js";
import type { SplitTakeOverDetail, TillSplitPicker } from "../widgets/split-picker.js";
import { NO_DISCOUNTS } from "../widgets/bill-discount-row.js";
import { partyHeadingName, tableChoice, tablesLabel } from "../widgets/table-targets.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { tableActionStep } from "./table-action-panel.js";
import { fallbackPortionKeys, sameSplitInputs, type SplitInputs } from "./table-order-sources.js";
import { splitQuestion } from "./table-split-summary.js";
import type {
  ActionStep,
  ActionVerb,
  OtherDraft,
  SplitRefusal,
  SplitRefusalDeclinedDetail,
  SplitTableDetail,
  TillTableOrderScreen,
} from "./till-table-order-screen.js";

export function splitTableStep(
  tableIds: readonly string[],
  tables: readonly TableState[],
  context: string,
  busy: boolean,
  onPick: (id: string, event: Event) => void,
): TemplateResult {
  const targets = tableIds.flatMap((id) => {
    const row = tables.find((candidate) => candidate.id === id);
    if (row === undefined) return [];
    const seats = row.today?.seats;
    const hint =
      seats == null ? t("floor.seats_not_set") : countText(seats, "floor.seats", "floor.seats_one");
    return [tableChoice(row, hint, (event) => onPick(id, event))];
  });
  return tableActionStep(
    "split-table",
    {
      title: t("table.action_split_table"),
      subtitle: context,
      label: fill(t("table.split_table_heading"), { party: context }),
    },
    html`<div class="action-options">${targets}</div>`,
    busy,
  );
}

export function splitGuestsField(
  side: "staying" | "leaving",
  table: string,
  text: string,
  busy: boolean,
  error: string,
  onChange: (event: Event, text: string) => void,
) {
  return guestsStepper({
    name: `${side}Guests`,
    label: fill(t("table.split_guests_at"), { table }),
    text,
    disabled: busy,
    error: error,
    onChange,
  });
}

interface SplitPickStep {
  heading: Parameters<typeof tableActionStep>[1];
  leaving: string;
  kept: string;
  sources: readonly SplitSource[] | undefined;
  picks: SplitPicks;
  holding: boolean;
  countsBad: boolean;
  readFailed: boolean;
  retryRead: () => void;
  message: string | TemplateResult | null;
  takeOverMessage: string | TemplateResult | null;
  relocationRefusal: string;
  attempted: boolean;
  asking: boolean;
  hasTable: boolean;
  busy: boolean;
  nameOf: (line: TabLine) => string;
  markOf: (line: TabLine) => string;
  contentsOf: (line: TabLine) => string;
  money: (amount: string) => string;
  stayingField: () => TemplateResult;
  leavingField: () => TemplateResult;
  question: (sources: readonly SplitSource[]) => TemplateResult;
  onPicks: (event: CustomEvent<{ split: SplitPicks }>) => void;
  onBillsGone: (event: Event) => void;
  onTakeOver: (event: CustomEvent<SplitTakeOverDetail>) => void;
  onCountKey: (event: KeyboardEvent) => void;
  onRefund: (event: CustomEvent<{ billId?: string; bill?: string }>) => void;
  onConfirmAnyway: (event: Event) => void;
  onConfirm: (event: Event) => void;
  onMoveGuests: (event: Event) => void;
}

export function splitPickStep({
  heading,
  leaving,
  kept,
  sources,
  picks,
  holding,
  countsBad,
  readFailed,
  retryRead,
  message,
  takeOverMessage,
  relocationRefusal,
  attempted,
  asking,
  hasTable,
  busy,
  nameOf,
  markOf,
  contentsOf,
  money,
  stayingField,
  leavingField,
  question,
  onPicks,
  onBillsGone,
  onTakeOver,
  onCountKey,
  onRefund,
  onConfirmAnyway,
  onConfirm,
  onMoveGuests,
}: SplitPickStep): TemplateResult {
  const body = html` ${
      sources?.length === 0 || readFailed
        ? nothing
        : html`<p class="split-note" data-split-hint>
            ${fill(t("table.split_pick_hint"), { table: leaving, kept })}
          </p>`
    }
    ${
      sources === undefined
        ? nothing
        : html`<till-split-picker
            .sources=${sources}
            .split=${picks}
            .nameOf=${nameOf}
            .markOf=${markOf}
            .contentsOf=${contentsOf}
            .money=${money}
            @split-picks=${onPicks}
            @split-bills-gone=${onBillsGone}
            @split-take-over=${onTakeOver}
          ></till-split-picker>`
    }
    <div class="split-counts" @keydown=${onCountKey}>${stayingField()} ${leavingField()}</div>
    ${asking && sources !== undefined ? question(sources) : nothing}`;
  const said =
    message !== null || takeOverMessage !== null || relocationRefusal !== "" || readFailed;
  const messages = html`<div class="table-action-message" slot="message">
    ${
      message === null
        ? nothing
        : html`<div data-split-refusal @refund-excess=${onRefund}>${formMessage(message)}</div>`
    }
    ${
      takeOverMessage === null
        ? nothing
        : html`<div data-split-take-over-refusal>${formMessage(takeOverMessage)}</div>`
    }
    ${formMessage(relocationRefusal)}
    ${
      readFailed
        ? html`<div data-split-read-failed>
            ${firstReadNotice({ failed: "table.split_read_failed" }, retryRead, true)}
          </div>`
        : nothing
    }
  </div>`;
  const actions = html`<wt-foot-button-bar>
    ${said ? messages : nothing}
    ${
      asking
        ? html`<wt-button
              data-split-anyway
              variant="secondary"
              ?disabled=${countsBad}
              @click=${onConfirmAnyway}
            >
              ${t("table.split_anyway")}
            </wt-button>
            <wt-button data-split-move-guests variant="primary" @click=${onMoveGuests}>
              ${t("table.action_move_guests")}
            </wt-button>`
        : html`<wt-button
            data-split-confirm
            variant=${sources === undefined || holding ? "secondary" : "primary"}
            ?disabled=${sources === undefined || holding || (attempted && countsBad)}
            @click=${onConfirm}
          >
            ${!hasTable ? heading.title : fill(t("table.split_confirm"), { table: heading.subtitle })}
          </wt-button>`
    }
  </wt-foot-button-bar>`;
  return tableActionStep("split-pick", heading, body, busy, actions);
}

export type SplitSide = "staying" | "leaving";

/** A bill-less draft comes from the order screen, a bill's from Split a table's panel. */
export type TakeOverAsked = Pick<OtherDraft, "id" | "revision"> & {
  ownerName: string | null;
  billId?: string;
};

export const NO_SPLIT_PICKS: SplitPicks = { whole: new Set(), picks: new Map() };

/** What the foot says when a refusal's own sentence would claim the rows were read again and they
 * were not. */
const splitRowsUnreadSentence = (): string => t("table.split_updated_elsewhere");

export interface TableOrderSplitOptions {
  host: TillTableOrderScreen;
  splitTableId: string | null;
  splitPicks: SplitPicks;
  splitStaying: string;
  splitLeaving: string;
  splitAttempted: boolean;
  splitCountRefusal: { field: SplitSide; message: string } | null;
  splitMessage: string | TemplateResult | null;
  splitTakeOverMessage: string | TemplateResult | null;
  splitAsking: boolean;
  actionStep: ActionStep;
  actionVerb: ActionVerb | null;
  readonly relocationRefusal: string;
  takeOverPending: TakeOverAsked | null;
  readonly takeOverSent: number | null;
  actionControlCurrent: (event: Event) => boolean;
  actionsChanged: () => void;
  savedGuestCount: () => string;
  moveActionBaseline: () => void;
  actionsHoldWork: () => boolean;
  closeActions: () => void;
  dispatch: (type: string, detail: unknown) => void;
  setReopenedSplitBaseline: () => void;
  focusStep: () => void;
  stepFocusPending: () => boolean;
  clearRelocation: () => void;
  allergy: () => SplitInputs["allergy"];
  nameForLine: (line: TabLine) => string;
  waitingMark: (line: TabLine) => string;
  pickContents: (line: TabLine, dishes: readonly PlacedDish[], lines: readonly TabLine[]) => string;
  money: (amount: string) => string;
  leavingActions: (choose: () => void) => void;
  prepareRelocation: (verb: "move", table: TableState, proceed: (prompt: object) => void) => void;
  retireActions: () => void;
  sendTableAction: (verb: "move", table: TableState, prompt: object) => void;
}

export class TableOrderSplitPanel {
  constructor(private readonly options: TableOrderSplitOptions) {}

  get prompt(): object | undefined {
    return this.#splitPrompt;
  }

  #splitPrompt?: object;
  // Reopening a refused split retains whether the original party had a count.
  #splitStartedWithCount = new WeakMap<object, boolean>();
  #splitDrawn?: SplitSource[];
  /** The selected bills the app was last told of; null when it must be told whatever they are. */
  #splitObserved: string | null = "";
  /** The last read this panel saw answer: a later failed read keeps its rows. */
  #splitAnswered?: SplitSources;
  /** A refusal not yet weighed against what is open, which only a screen in the page can see. */
  #splitRefusalDue: SplitRefusal | null = null;
  /** A refusal the panel did not reopen for, until the app can be told. */
  #splitDeclined?: SplitRefusal;
  /** The count's control that held focus when the till went busy. */
  #busyFocus?: HTMLElement;
  /** Bills a read took away or changed, each stopping one press with its name as last drawn. */
  #splitGone = new Map<string, string>();
  #splitChanged = new Map<string, string>();
  /** The stop on screen: no press says it again, so a read that moves its bill re-words it. */
  #splitSaid?: { billId: string; name: string; text: string };
  /** Outlives the panel, so a bill gone from a refused selection is still named when it reopens. */
  #splitNames = new Map<string, string>();
  #splitRows?: { inputs: SplitInputs; sources: SplitSource[] };

  tableStep(): TemplateResult {
    const options = this.options;
    const party = options.host.party!;
    return splitTableStep(
      party.tableIds,
      options.host.tables,
      partyHeadingName(party, options.host.tables),
      options.host.busy,
      (id, event) => {
        if (!options.actionControlCurrent(event)) return;
        options.splitTableId = id;
        this.#openSplitPick(id);
        options.actionsChanged();
      },
    );
  }

  #openSplitPick(tableId: string): void {
    const options = this.options;
    this.reset();
    options.splitStaying = options.savedGuestCount();
    this.#splitPrompt = {};
    this.#splitStartedWithCount.set(this.#splitPrompt, options.splitStaying !== "");
    options.actionStep = "split-table-pick";
    options.moveActionBaseline();
    options.dispatch("split-table-open", { tableId, prompt: this.#splitPrompt });
  }

  reset(): void {
    const options = this.options;
    options.splitPicks = NO_SPLIT_PICKS;
    options.splitStaying = "";
    options.splitLeaving = "";
    options.splitAttempted = false;
    options.splitCountRefusal = null;
    options.splitMessage = null;
    options.splitTakeOverMessage = null;
    options.splitAsking = false;
    this.#splitPrompt = undefined;
    this.#splitAnswered = undefined;
    this.#splitRows = undefined;
    this.#splitDrawn = undefined;
    this.#splitObserved = "";
    this.#splitGone.clear();
    this.#splitChanged.clear();
    this.#splitSaid = undefined;
  }

  /** A party on one table is never offered Split a table, so it has no panel to stay on. */
  #splitPanelHolds(tableId: string | null): boolean {
    const held = this.options.host.party?.tableIds ?? [];
    return tableId !== null && held.length > 1 && held.includes(tableId);
  }

  follow(refusalChanged: boolean, partySwitched: boolean): void {
    const options = this.options;
    const onList = options.actionStep === "split-table";
    const onTable = options.actionStep === "split-table-pick";
    if (
      ((onList || onTable) && partySwitched) ||
      (onList && (options.host.party?.tableIds.length ?? 0) < 2) ||
      (onTable && !this.#splitPanelHolds(options.splitTableId))
    )
      options.closeActions();
    if (refusalChanged) this.#splitRefusalDue = options.host.splitRefusal;
    if (partySwitched) this.#splitRefusalDue = null;
    if (options.host.isConnected) {
      const refusal = this.#splitRefusalDue;
      this.#splitRefusalDue = null;
      if (refusal !== null && this.#splitPanelHolds(refusal.tableId)) {
        if (options.actionsHoldWork()) this.#splitDeclined = refusal;
        else this.#reopenSplitPick(refusal);
      }
    }
    this.#tidySplit();
  }

  tellDeclined(): void {
    const refusal = this.#splitDeclined;
    if (refusal === undefined) return;
    this.#splitDeclined = undefined;
    this.options.dispatch("split-refusal-declined", {
      refusal,
    } satisfies SplitRefusalDeclinedDetail);
  }

  /** Unsaved work is measured from a panel opened afresh, so what comes back is protected. */
  #reopenSplitPick(refusal: SplitRefusal): void {
    const options = this.options;
    options.closeActions();
    options.actionStep = "split-table-pick";
    options.splitTableId = refusal.tableId;
    options.splitPicks = {
      whole: new Set(refusal.selection.wholeBillIds),
      picks: new Map(
        refusal.selection.loose.map(({ billId, lineIds }) => [billId, new Set(lineIds)]),
      ),
    };
    options.splitStaying = refusal.staying;
    options.splitLeaving = refusal.leaving;
    this.#splitPrompt = refusal.prompt;
    if (refusal.field === undefined) options.splitMessage = refusal.message;
    else options.splitCountRefusal = { field: refusal.field, message: refusal.message };
    options.setReopenedSplitBaseline();
    this.#splitObserved = null;
    options.focusStep();
  }

  /** A panel with no rows drawn yet may be holding a refused selection, so it is compared with the
   * rows it is about to draw. */
  #tidySplit(): void {
    const options = this.options;
    if (options.actionStep !== "split-table-pick") return;
    const sources = this.#splitSources();
    if (sources === undefined || sources === this.#splitDrawn) return;
    const picks = options.splitPicks;
    const before = new Map(
      (this.#splitDrawn ?? sources).map((source) => [
        source.bill.workingOrderId,
        rowsOf(source, picks),
      ]),
    );
    const { split, gone, changed } = tidySplit(before, sources, picks);
    const lastDrawn = (id: string) =>
      this.#splitNames.get(id) ?? billNumberLabel({ billNumber: null });
    for (const id of gone) {
      this.#splitGone.set(id, lastDrawn(id));
      this.#splitChanged.delete(id);
    }
    for (const id of changed) this.#splitChanged.set(id, lastDrawn(id));
    // A bill listed again has not left, yet it came back unticked, so it still stops one press. A
    // bill comes back under a new number, so a sentence names what its row says now.
    const listed = new Map(sources.map((source) => [source.bill.workingOrderId, source.bill]));
    for (const [id, bill] of listed)
      if (this.#splitGone.delete(id) || this.#splitChanged.has(id))
        this.#splitChanged.set(id, billLabel(bill));
    for (const [id, name] of this.#splitChanged)
      if (!listed.has(id)) {
        this.#splitChanged.delete(id);
        this.#splitGone.set(id, name);
      }
    this.#followSplitSaid(listed);
    const [held] = heldSelected(sources, split);
    if (held !== undefined) options.splitMessage = null;
    const active = (options.host.renderRoot as ShadowRoot).activeElement;
    if (active?.matches("[data-first-read-retry]")) options.focusStep();
    const onQuestion = active?.matches("[data-split-move-guests], [data-split-anyway]") === true;
    const questionGoes =
      options.splitAsking && (held !== undefined || !nothingStays(sources, split));
    if (questionGoes) this.leaveQuestion();
    if (held !== undefined) {
      if ((onQuestion || active?.matches("[data-split-confirm]")) && !options.stepFocusPending())
        void this.#focusTakeOver(held.bill.workingOrderId);
    } else if (questionGoes && onQuestion) void this.focusOnceDrawn("[data-split-confirm]");
    if (samePicks(split.whole, picks.whole) && sameBillPicks(split.picks, picks.picks)) return;
    options.splitPicks = split;
    options.actionsChanged();
  }

  #splitHeld(sources = this.#splitSources()): SplitSource[] {
    return sources === undefined ? [] : heldSelected(sources, this.options.splitPicks);
  }

  #splitTakenSentence(held: readonly SplitSource[]): string {
    const names = held.map((source) => source.held!.ownerName);
    if (names.includes(null)) return t("table.split_taken_unnamed");
    return fill(t("table.split_taken"), {
      who: conjunctionList([...new Set(names as string[])], currentLocale()),
    });
  }

  /** Takes the next waiting stop, a gone bill before a changed one. */
  #takeSplitStop(): string | null {
    const [gone] = this.#splitGone;
    if (gone !== undefined) {
      this.#splitGone.delete(gone[0]);
      return this.#saySplitStop(gone[0], gone[1], false);
    }
    const [changed] = this.#splitChanged;
    if (changed === undefined) return null;
    this.#splitChanged.delete(changed[0]);
    if (this.#splitPrompt !== undefined)
      this.options.dispatch("split-table-stopped", {
        prompt: this.#splitPrompt,
        billId: changed[0],
      });
    return this.#saySplitStop(changed[0], changed[1], true);
  }

  #saySplitStop(billId: string, name: string, listed: boolean): string {
    const text = fill(t(listed ? "table.split_changed" : "table.split_bill_gone"), { bill: name });
    this.#splitSaid = { billId, name, text };
    return text;
  }

  #followSplitSaid(listed: ReadonlyMap<string, PartyBill>): void {
    const said = this.#splitSaid;
    if (said === undefined || this.options.splitMessage !== said.text) return;
    const bill = listed.get(said.billId);
    this.options.splitMessage = this.#saySplitStop(
      said.billId,
      bill === undefined ? said.name : billLabel(bill),
      bill !== undefined,
    );
    // It says now what that stop would say, so no later press says it again.
    if (bill === undefined) this.#splitGone.delete(said.billId);
  }

  /** Dispatched only in the page, so a change made while taken out is told once it is put back. */
  observe(): void {
    const options = this.options;
    if (options.actionStep !== "split-table-pick" || !options.host.isConnected) return;
    const billIds = [...options.splitPicks.whole, ...options.splitPicks.picks.keys()].sort();
    const observed = billIds.join(" ");
    if (observed === this.#splitObserved) return;
    this.#splitObserved = observed;
    if (this.#splitPrompt !== undefined)
      options.dispatch("split-table-observe", { prompt: this.#splitPrompt, billIds });
  }

  leaveQuestion(): void {
    this.options.splitAsking = false;
    this.options.clearRelocation();
    this.options.actionVerb = null;
  }

  async focusOnceDrawn(selector: string): Promise<void> {
    await this.options.host.updateComplete;
    this.options.host.renderRoot.querySelector<HTMLElement>(selector)?.focus();
  }

  /** Split can no longer take focus once a bill is held, so it goes to what the sentence asks for. */
  async #focusTakeOver(billId: string): Promise<void> {
    await this.options.host.updateComplete;
    await this.options.host.renderRoot
      .querySelector<TillSplitPicker>("till-split-picker")
      ?.focusTakeOver(billId);
  }

  /** A disabled control drops focus to the page, where no key reaches the panel, and it stays there. */
  followBusyFocus(): void {
    if (this.options.host.busy) {
      const active = (this.options.host.renderRoot as ShadowRoot).activeElement;
      this.#busyFocus = active?.matches("[data-split-pick] wt-count-row")
        ? deepestFocus(active)
        : undefined;
      return;
    }
    const control = this.#busyFocus;
    this.#busyFocus = undefined;
    if (control !== undefined) void this.#refocusCount(control);
  }

  async #refocusCount(control: HTMLElement): Promise<void> {
    await this.options.host.updateComplete;
    for (const host of hostsBetween(control, this.options.host.renderRoot))
      await host.updateComplete;
    if (document.activeElement === document.body) control.focus();
  }

  async focusTakeOverReply(billId: string): Promise<void> {
    await this.options.host.renderRoot
      .querySelector<TillSplitPicker>("till-split-picker")
      ?.focusBill(billId);
    // The refused line is at the foot, which the bill's row can leave below the window.
    if (this.options.splitTakeOverMessage !== null)
      this.options.host.renderRoot
        .querySelector("[data-split-pick] [data-split-take-over-refusal]")
        ?.scrollIntoView({ block: "nearest" });
  }

  takeOverReplied(): void {
    this.options.splitTakeOverMessage = this.options.host.splitTakeOverRefusal;
  }

  #anyBillPaid(): boolean {
    return this.options.host.bills.some((bill) => bill.status === "settled");
  }

  /** The panel's rows, or undefined until a read has answered and the person is known: with no person,
   * every draft would read as someone else's and hold its bill. */
  #splitSources(): SplitSource[] | undefined {
    const options = this.options;
    if (options.host.splitRead !== null && options.host.splitRead !== "failed")
      this.#splitAnswered = options.host.splitRead;
    const read = this.#splitAnswered;
    if (read === undefined || options.host.personId === "") return undefined;
    const inputs: SplitInputs = {
      read,
      bills: options.host.bills,
      drafts: options.host.partyDrafts,
      personId: options.host.personId,
      allergy: options.allergy(),
    };
    if (this.#splitRows !== undefined && sameSplitInputs(this.#splitRows.inputs, inputs))
      return this.#splitRows.sources;
    const sources = splitSourcesFrom(
      read,
      options.host.bills,
      options.host.partyDrafts,
      options.host.personId,
      (lines) => fallbackPortionKeys({ lines, allergy: inputs.allergy, discounts: NO_DISCOUNTS }),
    );
    this.#splitRows = { inputs, sources };
    return sources;
  }

  #splitCountError(text: string): string {
    return this.options.splitAttempted && parseGuestCount(text) === undefined
      ? t("seat.guest_count_invalid")
      : "";
  }

  #splitGuestsField(side: SplitSide, table: string) {
    const options = this.options;
    const text = side === "staying" ? options.splitStaying : options.splitLeaving;
    const staying = parseGuestCount(options.splitStaying);
    const leaving = parseGuestCount(options.splitLeaving);
    const stayingCount = staying?.guestCount ?? 0;
    const leavingCount = leaving?.guestCount ?? 0;
    const startedWithCount =
      this.#splitPrompt && this.#splitStartedWithCount.get(this.#splitPrompt);
    const transfersGuests = startedWithCount ?? options.savedGuestCount() !== "";
    const refused =
      options.splitCountRefusal?.field === side ? options.splitCountRefusal.message : "";
    return splitGuestsField(
      side,
      table,
      text,
      options.host.busy,
      this.#splitCountError(text) || refused,
      (event, value) => {
        event.stopPropagation();
        if (!options.actionControlCurrent(event)) return;
        if (side === "staying") options.splitStaying = value;
        else {
          const next = parseGuestCount(value);
          if (transfersGuests && next !== undefined && staying !== undefined) {
            const remaining = Math.max(0, stayingCount + leavingCount - (next.guestCount ?? 0));
            if (remaining > MAX_GUEST_COUNT) return;
            options.splitStaying = remaining === 0 ? "" : String(remaining);
            if (remaining !== stayingCount && options.splitCountRefusal?.field === "staying") {
              options.splitCountRefusal = null;
            }
          }
          options.splitLeaving = value;
        }
        if (refused !== "") options.splitCountRefusal = null;
        options.actionsChanged();
      },
    );
  }

  pickStep(): TemplateResult {
    const options = this.options;
    const party = options.host.party!;
    const row = options.host.tables.find((candidate) => candidate.id === options.splitTableId);
    const leaving = row === undefined ? "" : shownTableName(row);
    const kept = tablesLabel(
      party.tableIds.filter((id) => id !== options.splitTableId),
      options.host.tables,
    );
    const sources = this.#splitSources();
    this.#splitDrawn = sources;
    const placed = options.host.bills.flatMap(({ setMenus }) => setMenus?.dishes ?? []);
    const lines = this.#splitAnswered?.bills.flatMap((bill) => bill.lines) ?? [];
    if (sources !== undefined)
      this.#splitNames = new Map(
        sources.map((source) => [source.bill.workingOrderId, billLabel(source.bill)]),
      );
    const held = this.#splitHeld(sources);
    const message =
      held.length > 0
        ? this.#splitTakenSentence(held)
        : options.host.splitRowsUnread !== null &&
            options.splitMessage === options.host.splitRowsUnread.message
          ? splitRowsUnreadSentence()
          : options.splitMessage;
    // A take-over's answer reaches the drafts before its record is replaced; Split waits for both.
    const holding = held.length > 0 || options.takeOverSent !== null;
    const countsBad =
      parseGuestCount(options.splitStaying) === undefined ||
      parseGuestCount(options.splitLeaving) === undefined;
    const readFailed = sources === undefined && options.host.splitRead === "failed";
    const heading = {
      title: t("table.action_split_table"),
      subtitle: row === undefined ? "" : detailsHeading(row, null),
      label: fill(t("table.split_pick_heading"), {
        table: leaving,
        party: partyHeadingName(party, options.host.tables),
      }),
    };
    return splitPickStep({
      heading,
      leaving,
      kept,
      sources,
      picks: options.splitPicks,
      holding,
      countsBad,
      readFailed,
      retryRead: () => options.dispatch("split-table-retry", {}),
      message,
      takeOverMessage: options.splitTakeOverMessage,
      relocationRefusal: options.relocationRefusal,
      attempted: options.splitAttempted,
      asking: options.splitAsking,
      hasTable: row !== undefined,
      busy: options.host.busy,
      nameOf: (line) => options.nameForLine(line),
      markOf: (line) => options.waitingMark(line),
      contentsOf: (line) => options.pickContents(line, placed, lines),
      money: (amount) => options.money(amount),
      stayingField: () => this.#splitGuestsField("staying", kept),
      leavingField: () => this.#splitGuestsField("leaving", leaving),
      question: (sources) => this.#splitQuestion(sources, leaving, kept),
      onPicks: (event: CustomEvent<{ split: SplitPicks }>) => {
        event.stopPropagation();
        if (!options.actionControlCurrent(event)) return;
        options.splitPicks = event.detail.split;
        if (options.splitAsking) this.leaveQuestion();
        options.actionsChanged();
      },
      onBillsGone: (event: Event) => {
        event.stopPropagation();
        options.host.renderRoot
          .querySelector<HTMLElement>("[data-split-pick] [data-action-heading]")
          ?.focus();
      },
      onTakeOver: (event: CustomEvent<SplitTakeOverDetail>) => {
        event.stopPropagation();
        if (!options.actionControlCurrent(event)) return;
        const { billId, draftId, revision, ownerName } = event.detail;
        options.splitTakeOverMessage = null;
        options.takeOverPending = { id: draftId, revision, ownerName, billId };
      },
      onCountKey: (event: KeyboardEvent) => {
        if (!options.actionControlCurrent(event)) return;
        submitCountOnEnter(
          event,
          options.host.renderRoot.querySelector<HTMLElement>("[data-split-confirm]"),
        );
      },
      onRefund: (event: CustomEvent<{ billId?: string; bill?: string }>) =>
        this.#refundFromSplit(event),
      onConfirmAnyway: (event) => void this.#confirmSplitPick(event, true),
      onConfirm: (event) => void this.#confirmSplitPick(event),
      onMoveGuests: (event) => this.#splitMoveGuests(event),
    });
  }

  #splitQuestion(sources: readonly SplitSource[], leaving: string, kept: string): TemplateResult {
    return splitQuestion(sources, leaving, kept, this.options.splitPicks, () =>
      this.#anyBillPaid(),
    );
  }

  /** Refund for another bill leaves the panel, so it asks first, as any bill switch does. */
  #refundFromSplit(event: CustomEvent<{ billId?: string; bill?: string }>): void {
    const options = this.options;
    const { billId, bill } = event.detail;
    if (billId === undefined || billId === options.host.orderId) return;
    event.stopPropagation();
    if (!options.actionControlCurrent(event)) return;
    const sources = this.#splitSources();
    if (sources?.some((source) => source.bill.workingOrderId === billId) === false) {
      const name = bill ?? billNumberLabel({ billNumber: null });
      this.#splitGone.delete(billId);
      options.splitMessage = this.#saySplitStop(billId, name, false);
      return;
    }
    options.leavingActions(() => options.dispatch("refund-excess", event.detail));
  }

  /** The party keeps its count and leaves all its tables, so the steppers play no part. */
  #splitMoveGuests(event: Event): void {
    const options = this.options;
    if (!options.actionControlCurrent(event)) return;
    const table = options.host.tables.find((row) => row.id === options.splitTableId);
    if (table === undefined) return;
    options.prepareRelocation("move", table, (prompt) => {
      options.retireActions();
      options.sendTableAction("move", table, prompt);
    });
  }

  async #confirmSplitPick(event: Event, anyway = false): Promise<void> {
    const options = this.options;
    if (!options.actionControlCurrent(event)) return;
    const sources = this.#splitSources();
    const tableId = options.splitTableId;
    if (sources === undefined || tableId === null || this.#splitHeld(sources).length > 0) return;
    options.splitAttempted = true;
    options.splitCountRefusal = null;
    options.splitMessage = null;
    options.splitTakeOverMessage = null;
    const staying = parseGuestCount(options.splitStaying);
    const leaving = parseGuestCount(options.splitLeaving);
    if (staying === undefined || leaving === undefined) {
      await options.host.updateComplete;
      const section = options.host.renderRoot.querySelector("[data-split-pick]");
      if (section !== null) await focusFirstInvalid(section);
      return;
    }
    const stop = this.#takeSplitStop();
    if (stop !== null) {
      options.splitMessage = stop;
      return;
    }
    if (!anyway && nothingStays(sources, options.splitPicks)) {
      options.splitAsking = true;
      await this.focusOnceDrawn("[data-split-move-guests]");
      return;
    }
    const prompt = this.#splitPrompt;
    const selection = toSelection(sources, options.splitPicks);
    options.retireActions();
    options.dispatch("split-table", {
      tableId,
      selection,
      guestCounts: { staying: staying.guestCount, leaving: leaving.guestCount },
      ...(prompt === undefined ? {} : { prompt }),
      partyRevision: this.#splitAnswered!.partyRevision,
    } satisfies SplitTableDetail);
    options.closeActions();
  }
}
