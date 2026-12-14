import type { LitElement, ReactiveControllerHost } from "lit";
import type { PartyBill } from "../api/floor-api.js";
import { fill, t } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { offeredListsOf } from "../state/order-line.js";
import type { RecallLineDetail } from "../state/recall-command.js";
import { goneChoicesOf, recallLineOf } from "../state/recall-line.js";
import { recallOffer, type RecallStep } from "../state/recall-offer.js";
import type { SentSlice } from "../state/sent-panel.js";
import type { SentOffers } from "../widgets/sent-dish-sheet.js";
import type { SentChangeStep as SheetStep } from "../widgets/sent-change-step.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";

interface SentChangeStep<Pending> {
  pending: Pending;
  ask: boolean;
  refusal?: string | undefined;
  /** The box said it will not take the dish back: only Cancel… can take it off now. */
  cancelOnly?: boolean;
  /** A "can't go back" refusal, or Back after one, took away the control pressed: focus moves back
   * into the sheet once the screen takes taps. */
  refocus?: boolean;
  /** The box said the kitchen started the dish on its way back: once the screen takes taps, the
   * sheet says so if the dish can still be changed then. */
  started?: boolean;
  /** The kitchen has started the dish: the sheet says so before the Change dish window opens. */
  kitchen?: boolean;
}

/** Change…'s step, apart from the row's offers, which drop Change… while New order saves. */
export type SentChangeState<Pending> = SentChangeStep<Pending> &
  (
    | { busy: false }
    | {
        busy: true;
        /** The sheet's offers when Change… was tapped, drawn while the recall runs: the command
         * saving New order first would hide some. */
        shown: SentOffers;
        /** The dish on its way back, as the status under New order names it. */
        dish: string;
      }
  );

/** The bill the screen shows, and its New order. */
export interface SentChangeWhere {
  billId: string | undefined;
  store: WorkingOrderStore | null;
}

/** What Change… reads from, and asks of, the table screen. */
export interface SentChangeScreen<Pending> {
  where(): SentChangeWhere;
  /** The dish the open ⋮ sheet was opened on, kept while Change… or its window still needs it. */
  pending(): Pending | null;
  /** Whether the screen or the app's command is busy, so no step may start. */
  blocked(): boolean;
  members(): readonly SentSlice[] | undefined;
  /** The dish line of each member a Sent window can change, or undefined when it is read-only. */
  lines(members: readonly SentSlice[]): TabLine[] | undefined;
  /** Each dish's extras rows, by its line number. */
  children(): Map<number, TabLine[]>;
  live(line: TabLine): TillProduct | undefined;
  nameOf(line: TabLine): string;
  bills(): readonly PartyBill[];
  setMenuDishes(): ReadonlyMap<string, unknown>;
  /** Once drawn, focuses the first of `selectors` found in the open sent row. */
  focus(...selectors: string[]): void;
  openWindow(pending: Pending): void;
  /** Opens the Cancel sheet for the pending dish as one the kitchen has started. */
  cancelStarted(pending: Pending): void;
  dispatch(detail: RecallLineDetail): void;
  /** Whether the ⋮ sheet of `lineId`'s row is open. */
  sheetOpen(lineId: string): boolean;
  /** Done with the dish: its sheet closes and the screen lets go of it. */
  letGo(pending: Pending, lineId: string): void;
}

/** A sent dish's Change…: the step its ⋮ sheet shows, the recall it raises, and the recalled dish
 * opened in New order. */
export class SentChangeFlow<Pending> {
  #state: SentChangeState<Pending> | null = null;
  /** The dish a recall took back to New order, opened there once the app's command has finished
   * and New order holds it, while the screen still shows the bill and New order it went back to. */
  #recalled?: { id: string; where: SentChangeWhere };

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly screen: SentChangeScreen<Pending>,
  ) {}

  #set(state: SentChangeState<Pending> | null): void {
    this.#state = state;
    this.host.requestUpdate();
  }

  /** The step for `pending`, when it has one. */
  of(pending: Pending | null): SentChangeState<Pending> | undefined {
    return this.#state?.pending === pending ? this.#state : undefined;
  }

  /** What the ⋮ sheet of `pending` draws for its Change…, when it has a step; `offers` is what the
   * sheet offers. */
  step(pending: Pending, offers: SentOffers): SheetStep | undefined {
    const state = this.of(pending);
    return (
      state && {
        ask: state.ask && (state.busy || offers.change === "ask"),
        busy: state.busy,
        refusal: state.refusal,
        cancelOnly: state.cancelOnly,
        notStarted: () => this.recall(pending, offers),
        started: () => this.change(pending, "started", offers),
        kitchen: state.kitchen === true && this.#changeable(pending) ? true : undefined,
        kitchenCan: offers.change === false ? undefined : () => this.kitchenCan(pending),
        cancelInstead: offers.void ? () => this.screen.cancelStarted(pending) : undefined,
        back: () => this.change(pending, false, offers),
      }
    );
  }

  /** Whether the dish could still be changed in its window. The one rule for choosing and drawing
   * the kitchen step; it does not read what hides Change… (money held on the bill, a discount on
   * the dish, a part cancelled), so those drop only The kitchen can change it. */
  #changeable(pending: Pending): boolean {
    const members = pending === this.screen.pending() ? this.screen.members() : undefined;
    return members !== undefined && this.screen.lines(members) !== undefined;
  }

  clear(): void {
    this.#set(null);
  }

  /** Which step the sent dish `members`' Change… opens, or undefined where it is not offered. */
  offer(members: readonly SentSlice[]): RecallStep | undefined {
    const dishes = this.screen.lines(members);
    if (dishes === undefined) return;
    const children = this.screen.children();
    const extras = dishes.flatMap((dish) => children.get(dish.lineNo) ?? []);
    const bill = this.screen
      .bills()
      .find((each) => each.workingOrderId === members[0]!.row.workingOrderId);
    const held = members[0]!.kind === "held";
    return recallOffer({ dishes, extras, held }, bill, this.screen.setMenuDishes());
  }

  /** Opens `step`; with none, goes back to the dish's actions. `shown` is what the sheet offers. */
  change(pending: Pending, step: RecallStep | false, shown: SentOffers): void {
    if (pending !== this.screen.pending() || this.screen.blocked()) return;
    if (this.#state?.busy) return;
    if (step === "started") {
      this.#set(kitchenStep(pending));
      this.screen.focus(KITCHEN_FOCUS);
    } else if (step === "recall") this.recall(pending, shown);
    else {
      const refused = this.#state?.pending === pending && this.#state.cancelOnly === true;
      this.#set(
        step === "ask"
          ? { pending, ask: true, busy: false }
          : refused
            ? { ...this.#state!, ask: false, refocus: true }
            : null,
      );
      if (refused) return;
      const focus = step === "ask" ? "[data-sent-change-answer]" : "[data-sent-line-change]";
      this.screen.focus(focus, "[data-sent-action]:not([disabled])");
    }
  }

  /** Raises `recall-line` for the pending dish; the app's answer opens the dish in New order, or,
   * while its sheet is open, says why it did not go back or that the kitchen started it meanwhile.
   * With its sheet closed, a refusal lets go of the dish. */
  recall(pending: Pending, shown: SentOffers): void {
    const { screen } = this;
    const members = screen.members();
    const lines = members && screen.lines(members);
    if (pending !== screen.pending() || screen.blocked() || !lines) return;
    const dish = lines[0]!;
    const where = screen.where();
    const ask = this.#state?.pending === pending && this.#state.ask;
    const name = screen.nameOf(dish);
    const recall: SentChangeState<Pending> = { pending, ask, busy: true, shown, dish: name };
    this.#set(recall);
    const line = recallLineOf(
      dish,
      screen.children().get(dish.lineNo) ?? [],
      offeredListsOf(screen.live(dish)!),
    );
    const detail: RecallLineDetail = {
      lineIds: members!.map((member) => member.row.lineId),
      line,
      dish: name,
      goneChoices: goneChoicesOf(dish, line),
      settled: (result) => {
        if (this.#state !== recall) return;
        this.#set(null);
        const lineId = members![0]!.row.lineId;
        if (result !== undefined && "recalledLineId" in result) {
          screen.letGo(pending, lineId);
          this.#recalled = { id: result.recalledLineId, where };
        } else if (!screen.sheetOpen(lineId)) screen.letGo(pending, lineId);
        else {
          const cancelOnly = result?.cancelOnly === true;
          const started = result?.refused === "ticket.already_started";
          const refusal = result?.text;
          const refocus = !started && cancelOnly;
          this.#set({ pending, ask, busy: false, refusal, cancelOnly, refocus, started });
        }
      },
    };
    screen.dispatch(detail);
  }

  /** Runs as the screen is about to draw, `root` holding its sent dishes. */
  follow(root: ParentNode): void {
    if (this.#state !== null && !this.screen.blocked()) this.#settle(this.#state, root);
    this.#keepFocus(root);
  }

  /** Once the screen takes taps again: the sheet of a dish the kitchen started on its way back says
   * so, or, where the dish can no longer be changed, says why; and
   * focus that a "can't go back" refusal, or Back after one, took out of the sheet moves back into
   * it. The app's `#onRecallLine` reads the bill again before the screen takes taps. */
  #settle(state: SentChangeState<Pending>, root: ParentNode): void {
    const { pending } = state;
    if (state.started === true) {
      if (pending !== this.screen.pending() || this.screen.members() === undefined) {
        this.#set(null);
        return;
      }
      this.#set(this.#changeable(pending) ? kitchenStep(pending) : { ...state, started: false });
    } else if (state.refocus === true) this.#set({ ...state, refocus: false });
    else return;
    if (focusWithSent(root)) void this.#focusInSheet(root);
  }

  /** Once drawn, moves focus whose control in the open sheet the drawing removed, as a live update
   * replacing the question or a refusal's rows does. While the screen takes no taps, `#settle`
   * places focus once it does. */
  #keepFocus(root: ParentNode): void {
    const panel = root.querySelector<LitElement>("till-sent-orders");
    const focused = panel?.shadowRoot?.activeElement;
    if (this.#state === null || this.screen.blocked() || !focused?.closest("li[data-open]")) return;
    void this.#focusInSheet(root, () => !focused.isConnected);
  }

  async #focusInSheet(root: ParentNode, lost: () => boolean = () => true): Promise<void> {
    await this.host.updateComplete;
    const panel = root.querySelector<LitElement>("till-sent-orders");
    await panel?.updateComplete;
    const shadow = panel?.shadowRoot;
    const open = shadow?.querySelector<HTMLElement>("li[data-open] [data-sent-more][data-open]");
    if (!shadow || !open || !lost() || !focusWithSent(root)) return;
    if (shadow.activeElement?.closest("li[data-open]")) return;
    // Not the sheet's first action: Fire now or Not served, among others, act at once.
    const control = [
      KITCHEN_FOCUS,
      '[data-sent-change-kitchen="cancel"]',
      "[data-sent-line-change]",
      "[data-sent-line-void]",
      "[data-keep-open]:is(button, wt-answer-row)",
    ]
      .map((selector) =>
        shadow.querySelector<HTMLElement>(`li[data-open] ${selector}:not([disabled])`),
      )
      .find((found) => found !== null);
    (control ?? sheetOf(open))?.focus();
  }

  /** The kitchen can change the started dish: the Change dish window opens. */
  kitchenCan(pending: Pending): void {
    if (this.#state?.pending === pending && this.#state.kitchen === true)
      this.screen.openWindow(pending);
  }

  /** What the status under New order says while it saves: that a dish is on its way back, while
   * one is. */
  sendingWords(): string {
    const dish = this.#state?.busy === true ? this.#state.dish : undefined;
    return dish === undefined
      ? t("table.round_sending")
      : fill(t("table.change_taking_back"), { dish });
  }

  /** Opens the recalled dish in New order once it is there; forgets it once the screen shows
   * another bill or New order. */
  openRecalled(
    commandBusy: boolean,
    open: (store: WorkingOrderStore, line: OrderLine) => void,
  ): void {
    const recalled = this.#recalled;
    if (recalled === undefined || commandBusy) return;
    const { billId, store } = this.screen.where();
    if (billId !== recalled.where.billId || (store !== null && store !== recalled.where.store)) {
      this.#recalled = undefined;
      return;
    }
    const line = store?.lines.find((each) => each.draftLineId === recalled.id);
    if (line === undefined) return;
    this.#recalled = undefined;
    open(store!, line);
  }
}

const KITCHEN_FOCUS = '[data-sent-change-kitchen="can"]';

function kitchenStep<Pending>(pending: Pending): SentChangeState<Pending> {
  return { pending, ask: false, busy: false, kitchen: true };
}

/** The ⋮ sheet's own surface, which takes focus when none of its controls can. */
function sheetOf(more: Element): HTMLElement | null | undefined {
  return more.shadowRoot
    ?.querySelector("wt-step-sheet")
    ?.shadowRoot?.querySelector<HTMLElement>('[part="sheet"]');
}

/** Whether focus is nowhere, or among the sent dishes, where a dish was being taken back from. */
export function focusWithSent(root: ParentNode): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return root.querySelector("till-sent-orders")?.matches(":focus-within") === true;
}
