import {
  leaveCoordinatorFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import { nothing, type TemplateResult } from "lit";
import type { PartyBill, TableState } from "../api/floor-api.js";
import { fill, t } from "../i18n/t.js";
import { sameBillPicks, samePicks, type Picks } from "../state/portion-selection.js";
import { sameGuestCount } from "../widgets/guest-count.js";
import { pickableTables } from "../widgets/table-picker.js";
import { partyHeadingName, seatedRead } from "../widgets/table-targets.js";
import { tableActionPanel } from "./table-action-panel.js";
import {
  billTargetPicker,
  tableTargetPicker,
  type DishDestination,
  type TableOrderMoveOptions,
  type TableOrderMoveDishes,
} from "./till-table-order-move-panel.js";
import type {
  ActionStep,
  ActionVerb,
  MoveBillDetail,
  TableRelocationOpenDetail,
} from "./till-table-order-screen.js";
import type {
  TableOrderSplitOptions,
  TableOrderSplitPanel,
} from "./till-table-order-split-panel.js";

/** The table actions that name a table: Move guests, Join a table and Move this bill. */
export type TableVerb = "move" | "join" | "move-bill";

interface ActionDraft {
  tableId: string | null;
  picks: Picks;
  moveTo: DishDestination | undefined;
  whole: ReadonlySet<string>;
  billPicks: ReadonlyMap<string, Picks>;
  staying: string;
  leaving: string;
}

function sameActionDraft(a: ActionDraft, b: ActionDraft): boolean {
  return (
    a.tableId === b.tableId &&
    a.moveTo === b.moveTo &&
    samePicks(a.picks, b.picks) &&
    samePicks(a.whole, b.whole) &&
    sameBillPicks(a.billPicks, b.billPicks) &&
    sameGuestCount(a.staying, b.staying) &&
    sameGuestCount(a.leaving, b.leaving)
  );
}

export type TableOrderActionWindowOptions = Pick<
  TableOrderSplitOptions & TableOrderMoveOptions,
  | "host"
  | "splitTableId"
  | "splitPicks"
  | "splitStaying"
  | "splitLeaving"
  | "splitAsking"
  | "actionStep"
  | "actionVerb"
  | "moveDishesPicks"
  | "moveDishesTo"
  | "savedGuestCount"
  | "dispatch"
  | "money"
  | "actionControlCurrent"
  | "shownBillLabel"
> & {
  relocationRefusal: string;
  readonly splitPanel: TableOrderSplitPanel;
  readonly moveDishes: TableOrderMoveDishes;
  editorOpen: () => boolean;
  focusMenuOpener: () => void;
  shownBills: () => PartyBill[];
};

export class TableOrderActionWindow {
  readonly #actionId = {};
  #actionScope?: DraftScope<ActionDraft>;
  #actionBaseline?: ActionDraft;
  #actionLeave?: LeaveCoordinator;
  #actionOpening = 0;
  #relocationPrompt: object | null = null;
  #drawnStep: ActionStep = "closed";
  #stepFocus?: "step" | "menu";

  constructor(private readonly options: TableOrderActionWindowOptions) {}

  invalidateOpening(): void {
    this.#actionOpening++;
  }

  /** Reconnect measures retained choices against the saved baseline from before disconnect. */
  disconnect(): void {
    this.invalidateOpening();
    this.#actionScope?.dispose();
    this.#actionScope = undefined;
    this.#actionLeave = undefined;
  }

  retireActions(): void {
    this.#actionOpening++;
    this.#actionScope?.dispose();
    this.#actionScope = undefined;
    this.#actionBaseline = undefined;
    this.#actionLeave = undefined;
  }

  closeActions(): void {
    const options = this.options;
    this.clearRelocation();
    this.retireActions();
    options.actionStep = "closed";
    options.actionVerb = null;
    options.splitTableId = null;
    options.splitPanel.reset();
    options.moveDishes.resetPortion();
    options.moveDishesPicks = new Set();
    options.moveDishesTo = undefined;
  }

  chooseVerb(verb: ActionVerb, initialPicks?: () => Picks | undefined): void {
    const options = this.options;
    this.clearRelocation();
    options.actionVerb = verb;
    if (verb === "move-dishes") {
      options.moveDishes.resetPortion();
      options.moveDishesPicks = new Set();
      options.moveDishesTo = undefined;
      const opening = ++this.#actionOpening;
      const ready = () => {
        if (
          !options.host.isConnected ||
          opening !== this.#actionOpening ||
          options.actionVerb !== verb
        )
          return;
        const picks = initialPicks?.();
        if (initialPicks !== undefined && picks === undefined) {
          this.closeActions();
          return;
        }
        if (picks !== undefined) options.moveDishesPicks = picks;
        options.actionStep = "move-dishes";
        this.#stepFocus = "step";
        this.watchActions();
      };
      const event = new CustomEvent("move-dishes-open", {
        detail: { ready },
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      if (options.host.dispatchEvent(event)) ready();
      return;
    }
    options.actionStep = "pick";
    this.#stepFocus = "step";
    this.watchActions();
  }

  openSplit(): void {
    this.options.actionStep = "split-table";
    this.focusStep();
    this.watchActions();
  }

  get dishActionOpen(): boolean {
    return (
      this.options.actionVerb === "move-dishes" ||
      this.options.actionStep === "split-table" ||
      this.options.actionStep === "split-table-pick"
    );
  }

  watchActions(): void {
    const options = this.options;
    if (!this.dishActionOpen) {
      this.retireActions();
      return;
    }
    if (this.#actionScope) return;
    this.#actionLeave = leaveCoordinatorFor(options.host);
    if (!this.#actionLeave) return;
    this.#actionBaseline ??= this.#actionPayload();
    this.#actionScope = this.#actionLeave.register<ActionDraft>({
      id: this.#actionId,
      parent: options.host,
      current: () => this.#actionPayload(),
      snapshot: (value) => ({
        ...value,
        picks: new Set(value.picks),
        whole: new Set(value.whole),
        billPicks: new Map(value.billPicks),
      }),
      equal: sameActionDraft,
      restore: (value) => {
        options.splitTableId = value.tableId;
        options.moveDishesPicks = new Set(value.picks);
        options.moveDishesTo = value.moveTo;
        options.splitPicks = { whole: new Set(value.whole), picks: new Map(value.billPicks) };
        options.splitStaying = value.staying;
        options.splitLeaving = value.leaving;
      },
    });
    this.#actionScope.commit(this.#actionBaseline);
  }

  actionsChanged(): void {
    this.#actionScope?.changed();
  }

  #actionPayload(): ActionDraft {
    const options = this.options;
    return {
      tableId: options.splitTableId,
      picks: new Set(options.moveDishesPicks),
      moveTo: options.moveDishes.chosen(),
      whole: new Set(options.splitPicks.whole),
      billPicks: new Map(options.splitPicks.picks),
      staying: options.splitStaying,
      leaving: options.splitLeaving,
    };
  }

  /** What the panel holds now is what its unsaved work is measured from. */
  moveActionBaseline(): void {
    this.#actionBaseline = this.#actionPayload();
    this.#actionScope?.commit(this.#actionBaseline);
  }

  setReopenedSplitBaseline(): void {
    this.#actionBaseline = {
      ...this.#actionPayload(),
      whole: new Set(),
      billPicks: new Map(),
      staying: this.options.savedGuestCount(),
      leaving: "",
    };
  }

  /** An untouched staying side follows the stored count; a typed one stays, measured against it. */
  followStoredGuests(): void {
    const options = this.options;
    if (options.actionStep !== "split-table-pick") return;
    const stored = options.savedGuestCount();
    const baseline = this.#actionBaseline!;
    if (sameGuestCount(stored, baseline.staying)) return;
    if (sameGuestCount(options.splitStaying, baseline.staying)) options.splitStaying = stored;
    this.#actionBaseline = { ...baseline, staying: stored };
    this.#actionScope?.commit(this.#actionBaseline);
  }

  /** Read directly from the baseline, since a screen just put back has no scope to ask yet. A
   * question is checked anywhere in the till: replacing this step's scope would close one covering
   * it. */
  actionsHoldWork(): boolean {
    const baseline = this.#actionBaseline;
    return (
      (baseline !== undefined && !sameActionDraft(baseline, this.#actionPayload())) ||
      leaveCoordinatorFor(this.options.host)?.isAsking() === true
    );
  }

  /** A ⋮ item or switcher choice that leaves an open step asks first, as Back does, while the step
   * holds a choice. */
  leavingActions(choose: () => void): void {
    const options = this.options;
    if (!this.#actionScope) {
      choose();
      return;
    }
    const opening = this.#actionOpening;
    const step = options.actionStep;
    void this.#actionLeave!.request({
      scopes: [this.#actionId],
      reason: "navigation",
      proceed: () => {
        if (
          !options.host.isConnected ||
          options.host.busy ||
          opening !== this.#actionOpening ||
          step !== options.actionStep
        )
          return;
        this.closeActions();
        choose();
      },
    });
  }

  readonly #beforeTableActionClose = async (reason: LeaveReason): Promise<boolean> => {
    const options = this.options;
    if (options.host.busy) return false;
    if (options.actionStep === "move-dishes-table") {
      options.moveDishes.backToDishes();
      return false;
    }
    if (options.splitAsking) {
      options.splitPanel.leaveQuestion();
      void options.splitPanel.focusOnceDrawn("[data-split-confirm]");
      return false;
    }
    const opening = this.#actionOpening;
    const step = options.actionStep;
    if (this.#actionScope) {
      const result = await this.#actionLeave!.request({
        scopes: [this.#actionId],
        reason,
        proceed() {},
      });
      if (result !== "proceeded") return false;
    }
    if (
      !options.host.isConnected ||
      options.host.busy ||
      opening !== this.#actionOpening ||
      step !== options.actionStep
    )
      return false;
    this.clearRelocation();
    if (step !== "split-table-pick") return true;
    options.splitTableId = null;
    options.splitPanel.reset();
    options.actionStep = "split-table";
    this.moveActionBaseline();
    this.#actionScope?.changed();
    this.watchActions();
    return false;
  };

  clearRelocation(): void {
    this.#relocationPrompt = null;
    this.options.relocationRefusal = "";
  }

  prepareRelocation(
    verb: TableRelocationOpenDetail["verb"],
    table: TableState | null,
    proceed: (prompt: object) => void,
  ): void {
    const options = this.options;
    const prompt = {};
    const step = options.actionStep;
    const action = options.actionVerb;
    this.#relocationPrompt = prompt;
    options.relocationRefusal = "";
    const current = () =>
      options.host.isConnected &&
      this.#relocationPrompt === prompt &&
      options.actionStep === step &&
      options.actionVerb === action;
    const ready = () => {
      if (current()) proceed(prompt);
    };
    const refused = (message: string) => {
      if (current()) options.relocationRefusal = message;
    };
    const opening = new CustomEvent<TableRelocationOpenDetail>("table-relocation-open", {
      detail: { verb, table, prompt, ready, refused },
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    if (options.host.dispatchEvent(opening)) ready();
  }

  sendTableAction(verb: TableVerb, table: TableState, prompt: object): void {
    const tableId = table.id;
    if (verb === "move") this.options.dispatch("move-guests", { toTableId: tableId, prompt });
    else if (verb === "move-bill")
      this.options.dispatch("move-bill", {
        to: { tableId, seated: seatedRead(table) },
        prompt,
      } satisfies MoveBillDetail);
    else this.options.dispatch("join-tables", { tableId, prompt });
    this.closeActions();
  }

  #pickTable(table: TableState): void {
    const options = this.options;
    if (options.actionStep === "move-dishes-table") {
      this.prepareRelocation("move-dishes", table, (prompt) => {
        options.moveDishes.chooseTable(table, prompt);
      });
      return;
    }
    const verb: TableVerb =
      options.actionVerb === "move" || options.actionVerb === "move-bill"
        ? options.actionVerb
        : "join";
    this.prepareRelocation(verb, table, (prompt) => this.sendTableAction(verb, table, prompt));
  }

  #moveBillToCounter(): void {
    this.prepareRelocation("move-bill", null, (prompt) => {
      this.options.dispatch("move-bill", {
        to: { counter: true },
        prompt,
      } satisfies MoveBillDetail);
      this.closeActions();
    });
  }

  #pickBill(bill: PartyBill): void {
    this.options.dispatch("merge-bills", { fromBillId: bill.workingOrderId });
    this.closeActions();
  }

  tableTargets(): TableState[] {
    const options = this.options;
    const own = new Set(options.host.party?.tableIds ?? []);
    const keepOwn = options.actionVerb === "move" && own.size > 1;
    const partyZoneId = this.#partyZoneId();
    const zoneId = options.actionVerb === "join" ? partyZoneId : null;
    const ownRoomFirst = (table: TableState) =>
      partyZoneId !== null && table.zoneId === partyZoneId ? 0 : 1;
    const tables = pickableTables(
      options.host.tables.filter((table) => zoneId === null || table.zoneId === zoneId),
      options.host.zones,
    ).sort((a, b) => ownRoomFirst(a) - ownRoomFirst(b));
    const owned = keepOwn ? tables.filter((table) => own.has(table.id)) : [];
    return [...owned, ...tables.filter((table) => !own.has(table.id))];
  }

  /** The zone of the first of the party's tables this screen knows with one; null when none. */
  #partyZoneId(): string | null {
    for (const id of this.options.host.party?.tableIds ?? []) {
      const zoneId = this.options.host.tables.find((table) => table.id === id)?.zoneId;
      if (zoneId != null) return zoneId;
    }
    return null;
  }

  /** The party's other open bills, one holding a payment included, which Move dishes offers; never
   * a cancelled one. */
  otherOpenBills(): PartyBill[] {
    const party = this.options.host.party;
    if (party === null) return [];
    return this.options
      .shownBills()
      .filter(
        (bill) =>
          bill.workingOrderId !== this.options.host.orderId &&
          bill.partyId === party.id &&
          bill.status === "open" &&
          bill.cancelled !== true,
      );
  }

  /** The party's other open bills holding no payment, pending or received, and not reopened, which
   * merge offers, each with its name. The server decides whether it takes the chosen one. */
  otherBills(): PartyBill[] {
    return this.otherOpenBills().filter((bill) => !bill.hasPayments && !bill.reopened);
  }

  actionPanel(): TemplateResult | typeof nothing {
    const options = this.options;
    if (options.actionStep === "closed") return nothing;
    const bill = options.actionVerb === "merge" || options.actionVerb === "move-bill";
    const label =
      options.actionVerb === "move-dishes"
        ? t("table.action_move_dishes")
        : t(bill ? "table.bill_actions" : "table.actions_title");
    return tableActionPanel(
      this.#tableActionCanOpen,
      this.#beforeTableActionClose,
      (event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        const returned = options.moveDishes.returnToPortion();
        this.closeActions();
        if (!returned) this.#stepFocus = "menu";
      },
      this.#actionSection(),
      label,
    );
  }

  get #tableActionCanOpen(): boolean {
    // A new panel waits behind an editor. An already open panel keeps its draft underneath it.
    const editing = this.options.editorOpen();
    return (
      !editing ||
      this.options.host.renderRoot.querySelector<WtDialog>("[data-table-action-dialog]")?.open ===
        true
    );
  }

  #actionSection(): TemplateResult | typeof nothing {
    const options = this.options;
    switch (options.actionStep) {
      case "closed":
        return nothing;
      case "pick":
        return this.#targetPicker();
      case "move-dishes":
        return options.moveDishes.step();
      case "move-dishes-table":
        return this.#tablePicker();
      case "split-table":
        return options.splitPanel.tableStep();
      case "split-table-pick":
        return options.splitPanel.pickStep();
    }
  }

  #targetPicker(): TemplateResult {
    const options = this.options;
    const forTables =
      options.actionVerb === "move" ||
      options.actionVerb === "join" ||
      options.actionVerb === "move-bill";
    if (forTables) return this.#tablePicker();
    return billTargetPicker(
      this.otherBills(),
      options.shownBillLabel(),
      options.host.busy,
      (amount) => options.money(amount),
      (bill, event) => {
        if (options.actionControlCurrent(event)) this.#pickBill(bill);
      },
    );
  }

  #tablePicker(): TemplateResult {
    const options = this.options;
    const moveBill = options.actionVerb === "move-bill";
    const moveDishes = options.actionStep === "move-dishes-table";
    const closed = (zoneId: string | null) =>
      options.host.zones.some((zone) => zone.id === zoneId && zone.closed);
    const paid =
      moveBill &&
      options.shownBills().find((bill) => bill.workingOrderId === options.host.orderId)?.status ===
        "settled";
    // A paid bill goes only to the counter of its sale's department, which may not be this till's.
    const targets = paid ? [] : this.tableTargets();
    const label = this.#tablePickerHeading();
    return tableTargetPicker({
      targets,
      moveBill,
      moveDishes,
      partyId: options.host.party?.id,
      busy: options.host.busy,
      refusal: options.relocationRefusal,
      label,
      showLabel: moveBill || moveDishes || options.actionVerb === "move",
      title: t(
        moveDishes
          ? "table.action_move_dishes"
          : moveBill
            ? "table.action_move_bill"
            : options.actionVerb === "move"
              ? "table.action_move_guests"
              : "table.action_join",
      ),
      subtitle: moveDishes
        ? options.moveDishes.subtitle()
        : moveBill
          ? (options.shownBillLabel() ?? "")
          : options.host.party === null
            ? ""
            : options.actionVerb === "move"
              ? fill(t("table.move_guests_heading"), {
                  party: partyHeadingName(options.host.party, options.host.tables),
                })
              : partyHeadingName(options.host.party, options.host.tables),
      closed,
      counterClosed: () => !paid && closed(options.host.counterZoneId),
      onCounter: () => this.#moveBillToCounter(),
      onPick: (picked) => this.#pickTable(picked),
    });
  }

  #tablePickerHeading(): string {
    const options = this.options;
    if (options.actionStep === "move-dishes-table") return t("table.move_dishes_to");
    if (options.actionVerb === "move") return t("table.move_guests_to");
    const party = options.host.party;
    if (party === null) return t("table.actions_title");
    if (options.actionVerb === "move-bill") {
      const bill = options.shownBillLabel();
      return bill === undefined
        ? t("table.actions_title")
        : fill(t("table.move_bill_heading").replace(/:$/, ""), { bill });
    }
    return t("table.join_heading").replace("{party}", () =>
      partyHeadingName(party, options.host.tables),
    );
  }

  focusStep(): void {
    this.#stepFocus = "step";
  }

  get stepFocusPending(): boolean {
    return this.#stepFocus !== undefined;
  }

  noteStepFocus(): void {
    const options = this.options;
    if (options.actionStep === this.#drawnStep) return;
    const panel = options.host.renderRoot.querySelector("[data-action-panel]");
    const active = (options.host.renderRoot as ShadowRoot).activeElement;
    const inPanel = panel !== null && active !== null && panel.contains(active);
    if (options.actionStep === "closed") {
      if (inPanel) this.#stepFocus = "menu";
    } else if (inPanel) this.#stepFocus = "step";
    this.#drawnStep = options.actionStep;
  }

  placeStepFocus(): void {
    const focus = this.#stepFocus;
    this.#stepFocus = undefined;
    if (focus === "menu") {
      this.options.focusMenuOpener();
      return;
    }
    if (focus !== "step") return;
    const dialog = this.options.host.renderRoot.querySelector<WtDialog>("[data-action-panel]");
    if (dialog === null) return;
    if (!this.#tableActionCanOpen) {
      this.#stepFocus = "step";
      return;
    }
    void dialog.updateComplete.then(() => {
      if (dialog.open && dialog.isConnected)
        dialog.querySelector<HTMLElement>("[data-action-heading]")?.focus({ preventScroll: true });
    });
  }
}
