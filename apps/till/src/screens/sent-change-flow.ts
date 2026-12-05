import type { ReactiveControllerHost } from "lit";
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
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";

/** Change…'s step, apart from the row's offers, which drop Change… while New order saves. */
export interface SentChangeState<Pending> {
  pending: Pending;
  ask: boolean;
  busy: boolean;
  /** The sheet's offers when Change… was tapped, drawn while the recall runs: the command saving
   * New order first would hide some. */
  shown?: SentOffers;
  refusal?: string | undefined;
  /** The box said it will not take the dish back: only Cancel… can take it off now. */
  cancelOnly?: boolean;
  /** The dish on its way back, as the status under New order names it. */
  dish?: string;
}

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
  dispatch(detail: RecallLineDetail): void;
  /** Whether the ⋮ sheet of `lineId`'s row is open. */
  sheetOpen(lineId: string): boolean;
  /** Done with the dish: its sheet closes and the screen lets go of it. */
  letGo(pending: Pending, lineId: string): void;
  /** The kitchen started the dish while it was on its way back: the Change dish window opens. */
  started(pending: Pending, lineId: string): void;
}

/** A sent dish's Change…: the step its ⋮ sheet shows, the recall it raises, and the recalled dish
 * opened in New order. */
export class SentChangeFlow<Pending> {
  #state: SentChangeState<Pending> | null = null;
  /** The dish a recall took back to New order, opened there once the app's command has finished
   * and New order holds it, while the screen still shows the bill and New order it went back to. */
  #recalled?: { id: string; where: SentChangeWhere };
  /** A refusal that took away the control pressed, whose sheet's focus moves once its rows take it. */
  #refocus?: SentChangeState<Pending>;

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
  change(pending: Pending, step: RecallStep | false, shown?: SentOffers): void {
    if (pending !== this.screen.pending() || this.screen.blocked()) return;
    if (this.#state?.busy) return;
    if (step === "started") this.screen.openWindow(pending);
    else if (step === "recall") this.recall(pending, shown);
    else {
      const refused = this.#state?.pending === pending && this.#state.cancelOnly === true;
      this.#set(
        step === "ask"
          ? { pending, ask: true, busy: false }
          : refused
            ? { ...this.#state!, ask: false }
            : null,
      );
      const focus = step === "ask" ? "[data-sent-change-answer]" : "[data-sent-line-change]";
      this.screen.focus(focus, "[data-sent-action]:not([disabled])");
    }
  }

  /** Raises `recall-line` for the pending dish; the app's answer opens the dish in New order, or,
   * while its sheet is open, says why it did not go back or, where the kitchen started it
   * meanwhile, opens the Change dish window. With its sheet closed, a refusal lets go of the dish. */
  recall(pending: Pending, shown?: SentOffers): void {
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
        else if (result?.refused !== "ticket.already_started") {
          const refused: SentChangeState<Pending> = {
            pending,
            ask,
            busy: false,
            refusal: result?.text,
            cancelOnly: result?.cancelOnly === true,
          };
          this.#set(refused);
          if (refused.cancelOnly) this.#refocus = refused;
        } else if (pending === screen.pending()) screen.started(pending, lineId);
      },
    };
    screen.dispatch(detail);
  }

  /** Once the screen takes taps again, moves focus that a "can't go back" refusal took out of the
   * sheet to Cancel…, the one way left to change the dish; never to the sheet's first action, where a
   * repeated Enter would fire a held dish. `lost` says whether focus is still where the dish was
   * being taken back from. */
  refocus(lost: () => boolean): void {
    const refused = this.#refocus;
    if (refused === undefined || this.screen.blocked()) return;
    this.#refocus = undefined;
    if (this.#state === refused && lost())
      this.screen.focus("[data-sent-line-void]:not([disabled])");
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

/** Whether focus is nowhere, or among the sent dishes, where a dish was being taken back from. */
export function focusWithSent(root: ParentNode): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return root.querySelector("till-sent-orders")?.matches(":focus-within") === true;
}
