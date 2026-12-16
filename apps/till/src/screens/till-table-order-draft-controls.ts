import { OpenDraftRow } from "../widgets/draft-row-open.js";
import { scrollAreaOf } from "../widgets/row-text.js";
import { DraftDrag } from "./draft-drag.js";
import { DraftSelecting } from "./draft-selecting.js";
import { DraftMove } from "./draft-move.js";
import { OrderSelection } from "../state/order-selection.js";
import { draftMoveNames } from "./draft-course-heading.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { Draft, TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableOrderDraftDishes } from "./till-table-order-draft-dishes.js";

interface Sources {
  store: () => WorkingOrderStore | null;
  dishes: () => TableOrderDraftDishes;
  view: () => "menu" | "order";
  heldGroupIds: () => ReadonlySet<string> | undefined;
  heldInOrder: () => TillTableOrderScreen["groups"];
  sheetInsets: () => TillTableOrderScreen["orderSheetInsets"];
}

export class TableOrderDraftControls {
  readonly #screen: TillTableOrderScreen;
  readonly #sources: Sources;
  /** The draft lines the waiter checked, by the line's object identity, which a store keeps until the
   * line leaves it. */
  readonly selected = new OrderSelection();
  readonly openRow: OpenDraftRow;
  readonly drag: DraftDrag;
  readonly selecting: DraftSelecting;
  readonly move: DraftMove;
  #draftEpoch = 0;

  constructor(screen: TillTableOrderScreen, sources: Sources) {
    this.#screen = screen;
    this.#sources = sources;
    this.openRow = new OpenDraftRow(
      screen,
      () => screen.groupCommandBusy || screen.sentSelection.active,
      sources.store,
      () =>
        (screen.wide && screen.renderRoot.querySelector("[data-draft-pane]")) ||
        scrollAreaOf(screen),
      true,
    );
    this.drag = new DraftDrag(screen, {
      store: sources.store,
      layout: (store) => sources.dishes().draftLayout(store),
      selected: (line) => this.selected.has(line),
      api: () => screen.api,
      canDrag: (store) => this.canDragDraft(store),
      scope: () => this.draftArrangementScope(),
      groups: () => this.#draftDragGroups(),
      heldGroup: (id) => screen.groups.some((group) => group.id === id && group.state === "held"),
      remove: (store, lines) => void sources.dishes().removeDraftLines(store, lines, false),
    });
    this.selecting = new DraftSelecting(
      screen,
      {
        store: sources.store,
        canStart: (store) =>
          !screen.sentSelection.active &&
          screen.isConnected &&
          store === sources.store() &&
          !store.editsLocked &&
          !store.sending &&
          !screen.groupCommandBusy &&
          !screen.tablePayFirst,
        closeOpenRow: () => this.openRow.close(),
      },
      this.selected,
    );
    this.move = new DraftMove(
      screen,
      {
        canDrag: (store) => this.canDragDraft(store),
        scope: () => this.draftArrangementScope(),
        groups: () => this.#draftDragGroups(),
        api: () => screen.api,
        epoch: () => this.#draftEpoch,
        layout: (store) => sources.dishes().draftLayout(store),
        names: (store, layout) => draftMoveNames(store, layout, sources.heldInOrder(), screen),
        heldGroupIds: sources.heldGroupIds,
        heldInOrder: sources.heldInOrder,
        endSelecting: () => {
          if (this.selecting.active) this.selecting.end();
        },
        sheetInsets: sources.sheetInsets,
        moveButton: () =>
          screen.renderRoot.querySelector("[data-selection-foot] [data-draft-move]"),
      },
      this.selected,
    );
  }

  /** The draft this screen re-renders on. */
  #watchedDraft?: { store: WorkingOrderStore | null; stop: () => void };

  watchDraft(): void {
    const store = this.#sources.store();
    if (this.#watchedDraft !== undefined && this.#watchedDraft.store === store) return;
    this.#watchedDraft?.stop();
    this.#draftEpoch++;
    this.drag.end();
    this.#sources.dishes().resetAutomaticRouting();
    this.selecting.end();
    this.#sources.dishes().clearRows();
    this.move.close();
    if (store === null) {
      this.#watchedDraft = { store, stop: () => {} };
      return;
    }
    this.#noteDraftStart(store);
    this.#watchedDraft = {
      store,
      stop: store.subscribe(() => {
        this.#draftEpoch++;
        this.drag.end();
        this.#sources.dishes().cancelAutomaticRouting();
        if (store.sending) this.move.close();
        if (store.editsLocked) {
          this.move.close();
          this.selecting.end();
        }
        this.#noteDraftStart(store);
        this.#screen.requestUpdate();
      }),
    };
  }

  readonly #drafts = new WeakMap<WorkingOrderStore, Draft>();

  draftOf(store: WorkingOrderStore): Draft {
    let draft = this.#drafts.get(store);
    if (draft === undefined) {
      draft = { laterAddition: this.#screen.groups.length > 0 };
      this.#drafts.set(store, draft);
    }
    return draft;
  }

  #noteDraftStart(store: WorkingOrderStore): void {
    if (store.lineCount === 0) {
      this.#drafts.delete(store);
    } else {
      this.draftOf(store);
    }
  }

  stop(): void {
    this.#watchedDraft?.stop();
    this.#watchedDraft = undefined;
  }

  prepare(orderChanged: boolean): void {
    this.watchDraft();
    if (orderChanged && this.selecting.active) this.selecting.end();
    this.#endSelectingIfShut();
    this.#sources.dishes().refreshKept();
    if (this.drag.press !== undefined && !this.drag.current()) this.drag.end();
    this.move.closeIfStale();
  }

  /** Selecting ends when dishes are locked, hidden by Menu or no longer present. */
  #endSelectingIfShut(): void {
    if (!this.selecting.active) {
      this.selectionSent = false;
      return;
    }
    const store = this.#sources.store();
    if (store !== null) this.selected.prune(store.lines);
    if (
      store === null ||
      store.editsLocked ||
      (!this.#screen.wide && this.#sources.view() === "menu") ||
      this.selected.size === 0
    ) {
      const sent = this.selectionSent && this.selected.size === 0;
      this.selecting.end();
      this.selectionSent = false;
      if (sent) void this.#focusDraftTitle();
    }
  }

  draftArrangementScope(): string {
    const edit = this.#screen.billEdit;
    return JSON.stringify([
      this.#screen.orderId,
      this.#screen.party?.id,
      this.#screen.serviceVisit,
      edit === null ? null : [edit.billId, edit.editorVersion, edit.draftId, edit.draftRevision],
    ]);
  }

  #draftDragGroups(): string {
    return JSON.stringify([
      this.#screen.currentOrders?.revision,
      this.#screen.groups.map(({ id, state, position }) => [id, state, position]),
    ]);
  }

  canDragDraft(store: WorkingOrderStore): boolean {
    return (
      !this.#screen.sentSelection.active &&
      this.#screen.isConnected &&
      !this.#screen.tablePayFirst &&
      store === this.#sources.store() &&
      !store.editsLocked &&
      !store.sending &&
      !this.#screen.busy &&
      !this.#screen.groupCommandBusy &&
      !this.#screen.currentOrdersUnread &&
      (this.#screen.draftActionsAllowed ?? this.#screen.orderingAllowed)
    );
  }

  /** Set by Send these: when its ticked dishes leave the draft, focus goes to the order's heading. */
  selectionSent = false;

  async #focusDraftTitle(): Promise<void> {
    await this.#screen.updateComplete;
    this.#screen.renderRoot.querySelector<HTMLElement>("#draft-title")?.focus();
  }
}
