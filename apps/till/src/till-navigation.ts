import { UrlStateController, navigationGuardFor, type NavigationLeave } from "@waitron/ui";
import type { LitElement } from "lit";
import type { BuiltInScreen } from "./built-in-screens.js";
import { diag } from "./diagnostics.js";
import * as tabs from "./till-tab-switch.js";
import { OrderWindowSteps } from "./order-window-steps.js";
import {
  isDirectRefund,
  leavePayChild,
  leavesRetiredPay,
  payAncestors,
  payChildAllowed,
  payChildBack,
  payChildParent,
  payDialogsLocked,
  payReceiptParent,
  showsPay,
  withinPay,
} from "./till-pay-history.js";
import { onFoundPrintAgain, printAgainHistory } from "./print-again-history.js";
import { isTillDestination, tillPath, type TillDestination } from "./navigation.js";
import {
  replacementRetiredParent,
  clearDocumentParentAfterBack,
  foundDocumentChanges,
  foundDocumentKey,
  backTarget,
  historyStepAt,
  pageStep,
  isPayChild,
  noFoundDocument,
  opensOverPay,
  retireDocumentStep,
  retiredStepTarget,
  replaceTableStep,
  type PayChildStep,
  type PayPhase,
  type PayRoot,
  type PayStep,
  type Position,
  type RoutePosition,
  type Step,
  windowKey,
} from "./till-history-steps.js";
import type { Drill, SettlementDocument, SettlementNext } from "./state/till-app-types.js";

const noPayment = { "till-payment": null };
const noWindow = { [windowKey]: null };
const noTable = { "till-table": null, "till-bill": null, "till-pane": null, ...noWindow };
const noCollect = { "till-collect": null };
const noView = { "till-view": null, "till-station": null };
const noOrder = { ...noTable, ...noCollect, ...noPayment, ...noFoundDocument };

export type TablePane = "order" | "menu";
export interface TableAddress {
  tableId: string;
  billId: string;
  pane: TablePane;
}

export interface TillNavigationScreen {
  inShell(): boolean;
  handheld(): boolean;
  resolveScreen(requested: string | null): BuiltInScreen | undefined;
  activeTab(): BuiltInScreen | undefined;
  setActiveTab(value: BuiltInScreen | undefined): void;
  drill(): Drill | undefined;
  setDrill(value: Drill | undefined): void;
  counterZone(): string;
  floorAllZones(): boolean;
  rememberFloorZone(zone: string | null): void;
  floorReturnZone(): string | undefined;
  stopFirstFloorRead(): void;
  allowsDestination(destination: TillDestination): boolean;
  dismissStationChoices(): void;
  canOpenCounterZone(zone: string): boolean;
  restoreCounterZone(zone: string): Promise<void>;
  restoreTab(tab: BuiltInScreen, counterFloor: boolean): void;
  restoreTable(address: TableAddress): void;
  replaceInvalidTable(): void;
  tableOpening(): boolean;
  payingReopenedBill(): string | undefined;
  collectingCounter(): string | undefined;
  saveRound(): Promise<boolean>;
  counterBusy(): boolean;
  releaseCounterOrder(billId: string): void;
  closePay(surface: "table" | "counter"): void;
  closeRefundApprovalFromHistory(): void;
  closeRefundFromHistory(): void;
  closePayReceipt(next: SettlementNext): void;
  counterPaidOpen(): boolean;
  closeFoundDocument(): void;
}

export class TillNavigation {
  #writingUrl = false;
  #writingWithinStep = false;
  #livePay?: PayStep;
  #liveCollect?: Position & { billId: string };
  #approvedPayTraversal?: "close" | "floor" | "retired";
  #lastPosition?: RoutePosition;
  readonly #steps = new Map<number, Step>();
  readonly #url: UrlStateController;
  readonly #windowSteps: OrderWindowSteps;

  constructor(
    private readonly host: LitElement,
    private readonly screen: TillNavigationScreen,
    private readonly leave: NavigationLeave,
  ) {
    tabs.counterPanes(host, this, (pane) => {
      this.#windowSteps.toPageEntry(() => this.read("till-tab") === "counter");
      this.#afterRemoval(() => {
        if (pane) this.#writeStep({ "till-pane": pane }, false, undefined, true);
        else if (this.read("till-pane")) this.#back();
      });
    });
    this.#windowSteps = new OrderWindowSteps(host, {
      takesWindowSteps: (overPay) =>
        this.screen.inShell() &&
        tabs.pageTakesWindowSteps(this.screen, this, overPay, () => !!this.tableScreen()),
      overPay: () => this.#overPay() && !tabs.dockedPaid(this.host),
      shown: () => this.#shown(),
      push: (count) => this.#writeWindowStep(count, false),
      replace: (count) => this.#writeWindowStep(count, true),
      writing: () => this.#writingUrl,
    });
    this.#url = new UrlStateController(host, () => this.onHistory(), {
      ...tillPath,
      leave: this.#windowSteps.before({
        isDirty: () =>
          !this.#writingWithinStep &&
          this.#approvedPayTraversal === undefined &&
          (this.#payLocked() ||
            (this.#childBack(location.href)?.isDirty() ?? (!this.#withinPay() && leave.isDirty()))),
        request: async (proceed, signal, destination) => {
          if (this.#payLocked()) return "kept";
          return (this.#childBack(destination) ?? leave).request(proceed, signal, destination);
        },
      }),
    });
  }

  readonly collectionChanged = () => this.#windowSteps.schedule();

  #afterRemoval(action: () => void): void {
    this.#windowSteps.afterRemoval(action);
  }

  /** {@link #afterRemoval} for a move from or of Pay's own entry. */
  #payMove(action: () => void): void {
    this.#toPayEntry();
    this.#afterRemoval(action);
  }

  /** On a window's step over Pay, goes back to Pay's own entry before the next action. */
  #toPayEntry(): void {
    if (this.#overPay()) this.#windowSteps.toPageEntry(() => this.#overPay());
  }

  /** {@link #afterRemoval} for an action that answers whether it moved history. While a removal is
   * under way or waiting to start it answers yes; `otherwise`, the caller's work for a no, runs
   * whenever the action, once it runs, answers no. */
  #took(action: () => boolean, otherwise?: () => void): boolean {
    let answer: boolean | undefined;
    this.#afterRemoval(() => (answer = action()) || otherwise?.());
    return answer ?? true;
  }

  /** {@link #took} for a {@link #payMove}. */
  #payTook(action: () => boolean, otherwise?: () => void): boolean {
    this.#toPayEntry();
    return this.#took(action, otherwise);
  }

  read(key: string): string | null {
    return this.#url.read(key);
  }

  writeUrl(changes: Record<string, string | null>, replace = false): void {
    this.#afterRemoval(() => this.#write(changes, replace));
  }

  /** {@link tabs.writeRoom}, once any window-step removal under way or waiting to start has arrived. */
  writeZone = (changes: Record<string, string | null>): void =>
    this.#afterRemoval(() =>
      tabs.writeRoom(this, changes, (all, replace) => this.#write(all, replace)),
    );

  // Programmatic writes already apply their destination; only traversal restores it.
  #write(changes: Record<string, string | null>, replace: boolean): void {
    this.#writingUrl = true;
    try {
      void this.#url.write(changes, replace);
    } finally {
      this.#writingUrl = false;
    }
  }

  requestedTab(): BuiltInScreen | undefined {
    return this.screen.resolveScreen(this.read("till-tab"));
  }

  /** The screen changes at once; the address, which reads no history position, follows. */
  setActiveTab(key: string | undefined, replace = false, retainDestination = false): void {
    const read = (name: string) => this.read(name);
    const leave = () => retainDestination || this.#leaveCounterPaid();
    const { tab, zone } = tabs.switchTab(this.screen, read, key, replace, retainDestination, leave);
    if (key !== undefined && key !== "order")
      this.writeUrl(
        {
          "till-tab": tab ?? null,
          ...(zone === undefined ? {} : { "till-zone": zone }),
          ...(retainDestination ? {} : { ...noView, ...noOrder }),
        },
        replace,
      );
  }

  restoreDestination(): void {
    const requested = this.read("till-view");
    const destination =
      isTillDestination(requested) && this.screen.allowsDestination(requested) ? requested : null;
    this.screen.setDrill(destination === null ? undefined : { kind: destination });
    this.#afterRemoval(() =>
      this.#write(
        {
          ...(this.tableAddress() === undefined ? noPayment : {}),
          ...(!this.hasTableAddress() && !this.#step() ? { "till-pane": null } : {}),
          ...(this.#counterCollect() === undefined ? noCollect : {}),
          ...noFoundDocument,
          "till-view": destination,
          "till-station": destination === "station" ? this.read("till-station") : null,
        },
        true,
      ),
    );
    this.#windowSteps.schedule();
  }

  tableAddress(): TableAddress | undefined {
    const tableId = this.read("till-table");
    const billId = this.read("till-bill");
    const tab = this.read("till-tab");
    if (!tableId || !billId || (tab !== "floor" && tab !== "counter")) return undefined;
    return { tableId, billId, pane: this.read("till-pane") === "menu" ? "menu" : "order" };
  }

  hasTableAddress(): boolean {
    return tabs.hasTableAddress(this);
  }

  clearTable(tab: BuiltInScreen | undefined): void {
    this.#afterRemoval(() => {
      const bill = this.#step();
      this.#write({ "till-tab": tab ?? null, ...noView, ...noOrder }, true);
      replaceTableStep(this.#steps, bill, this.#position(), this.#route());
    });
  }

  tableScreen(): HTMLElementTagNameMap["till-table-order-screen"] | null {
    if (this.screen.tableOpening()) return null;
    return this.host.renderRoot.querySelector("till-table-order-screen");
  }

  async showTable(
    tableId: string,
    billId: string,
    address: TableAddress | null | undefined,
    current: () => boolean,
    menuAfterSwitch = false,
  ): Promise<void> {
    await this.host.updateComplete;
    const screen = this.tableScreen();
    await screen?.updateComplete;
    this.#windowSteps.settle();
    const removal = this.#windowSteps.removal();
    let shown: Promise<void> | undefined;
    // Runs in its turn among the actions waiting for the removal: one queued after it, such as Pay
    // on the bill this switches to, reads the address this writes.
    this.#afterRemoval(() => {
      if (!current()) return;
      const pay = this.#currentPay();
      if (
        address === null &&
        pay &&
        pay.counterBill === undefined &&
        this.tableAddress()?.tableId === tableId &&
        this.screen.payingReopenedBill() === billId
      )
        return this.#replacePayBill(pay, billId);
      const pane =
        (this.screen.handheld() && !menuAfterSwitch
          ? (address?.pane ?? screen?.historyPane)
          : undefined) ?? "order";
      this.#openTable(tableId, billId, pane, address !== undefined);
      if (menuAfterSwitch && this.screen.handheld()) this.setPane("menu", false);
      if (address != null || menuAfterSwitch)
        shown = screen?.showHistoryPane(menuAfterSwitch ? "menu" : pane);
    });
    if (removal) await removal;
    await shown;
  }

  changePane(event: CustomEvent<{ pane: TablePane; push: boolean }>): void {
    const screen = this.tableScreen();
    if (!this.screen.handheld() || screen === null || !this.tableAddress()) return;
    const { pane, push } = event.detail;
    if (push) event.preventDefault();
    this.#afterRemoval(() => {
      if (push) {
        this.setPane(pane, false);
        if (this.tableAddress()?.pane === pane) void screen.showHistoryPane(pane);
        return;
      }
      const step = this.#step();
      const parent = step && this.#steps.get(step.parent);
      if (
        pane !== "order" ||
        !parent ||
        parent.epoch !== step.epoch ||
        parent.route !== this.#route(pane) ||
        this.leave.isDirty() ||
        !this.#back()
      )
        this.setPane(pane, true);
    });
  }

  #openTable(tableId: string, billId: string, pane: TablePane, replace: boolean): void {
    const opening = this.#step()?.opening ?? this.#position()?.index;
    this.#writeStep(
      {
        "till-tab": this.read("till-tab") === "counter" ? "counter" : "floor",
        ...noView,
        "till-table": tableId,
        "till-bill": billId,
        "till-pane": replace && pane === "menu" ? "menu" : null,
        ...noWindow,
        ...noCollect,
        ...noPayment,
      },
      replace,
      opening,
      replace && this.tableAddress()?.tableId === tableId,
    );
    if (!replace && pane === "menu") this.setPane("menu", false);
  }

  private setPane(pane: TablePane, replace: boolean): void {
    if (this.tableAddress() === undefined) return;
    this.#writeStep(
      { "till-pane": pane === "menu" ? "menu" : null },
      replace,
      this.#step()?.opening,
      true,
    );
  }

  openCounterCollect(billId: string): void {
    this.#windowSteps.toPageEntry(() => this.read("till-tab") === "counter");
    this.#afterRemoval(() => {
      if (this.read("till-tab") !== "counter") return;
      const previous = this.read("till-collect");
      const collect = { "till-collect": billId, ...noPayment };
      if (previous !== billId) this.#writeStep(collect, previous !== null, undefined, true);
      const position = this.#position();
      if (position && this.read("till-collect") === billId)
        this.#liveCollect = { ...position, billId };
    });
  }

  #counterCollect(): (Position & { billId: string }) | undefined {
    const collect = this.#liveCollect;
    return collect?.billId === this.screen.collectingCounter() ? collect : undefined;
  }

  backFromCounterCollect(otherwise?: () => void): boolean {
    this.#windowSteps.toPageEntry(() => this.#counterCollect() !== undefined);
    return this.#took(() => {
      const collect = this.#counterCollect();
      return collect !== undefined && this.read("till-collect") === collect.billId && this.#back();
    }, otherwise);
  }

  openPay(billId: string, surface: "table" | "counter", phase: PayRoot = "pay"): void {
    this.#payMove(() => this.#openPay(billId, surface, phase));
  }

  #openPay(billId: string, surface: "table" | "counter", phase: PayRoot): void {
    if (surface === "table" && this.tableAddress()?.billId !== billId) return;
    if (surface === "counter" && this.tableAddress() !== undefined) return;
    const position = this.#position();
    if (!position) return;
    const current = this.#currentPay();
    this.#writePay(
      phase,
      current?.parent ?? position.index,
      current !== undefined,
      surface === "counter" ? billId : undefined,
    );
  }

  #writePay(phase: PayPhase, parent: number, replace = false, counterBill?: string): void {
    this.#writeStep({ "till-payment": phase, ...noWindow }, replace, this.#step()?.opening, true);
    const position = this.#position();
    if (position && this.read("till-payment") === phase) {
      this.#livePay = { ...position, route: this.#route(), parent, phase, counterBill };
      const step = this.#step();
      if (step) step.payment = phase;
    }
  }

  #currentPay(): PayStep | undefined {
    const pay = this.#livePay;
    const route = this.#route(undefined, undefined, null);
    return showsPay(pay, this.#position(), this.#shown(), route) ? pay : undefined;
  }

  #overPay(): boolean {
    return !!(this.#currentPay() ?? this.#payBeneath());
  }

  /** The live Pay when the address shows a window's step over its entry, whatever Pay's screen. */
  #payBeneath(): PayStep | undefined {
    const pay = this.#livePay;
    const shown = this.#shown();
    const route = this.#route(undefined, pay?.phase, null);
    return shown > 0 && showsPay(pay, this.#position(), shown, route) ? pay : undefined;
  }

  /** Whether the browser came to the live Pay's entry from a window's step over it. */
  #fromPayWindow(from: RoutePosition | undefined): boolean {
    const pay = this.#currentPay();
    if (!pay || !from || from.epoch !== pay.epoch || from.index <= pay.index) return false;
    return from.route === this.#route(undefined, undefined, String(from.index - pay.index));
  }

  #shown(): number {
    return Number.parseInt(this.read(windowKey) ?? "", 10) || 0;
  }

  /** The Pay step it compares with is read once any window-step removal under way or waiting to
   * start has arrived; a check made before then answers that the visit is still current. */
  payVisitGuard(): () => boolean {
    let pay: PayStep | undefined;
    this.#afterRemoval(() => (pay = this.#currentPay()));
    return () => pay === undefined || this.#currentPay() === pay;
  }

  #replacePayBill(pay: PayStep, billId: string): void {
    if (this.tableAddress()?.billId === billId) return;
    const step = this.#step();
    if (step?.retiredParent !== undefined)
      step.retiredParent = replacementRetiredParent(this.#steps, step, step.retiredParent);
    this.#writeStep({ "till-bill": billId }, true, undefined, true);
    this.#livePay = { ...pay, route: this.#route() };
  }

  enterSplit(otherwise?: () => void): boolean {
    return this.#payTook(() => {
      const pay = this.#currentPay();
      if (pay?.phase === "share") return this.#back();
      if (pay?.phase === "pay") this.#writePay("split", pay.parent, false, pay.counterBill);
      return false;
    }, otherwise);
  }

  leaveSplit(otherwise?: () => void): boolean {
    return this.#payTook(() => this.read("till-payment") === "split" && this.#back(), otherwise);
  }

  startShare(): void {
    this.#payMove(() => {
      const pay = this.#currentPay();
      if (pay?.phase === "split") this.#writePay("share", pay.parent, false, pay.counterBill);
    });
  }

  enterPayChild(phase: PayChildStep, otherwise?: () => void): boolean {
    return this.#payTook(() => {
      const pay = this.#currentPay();
      const refundTrackable = () =>
        !!this.#step() &&
        !!this.host.renderRoot.querySelector("till-bill-pay-dialog")?.canTrackRefundAcknowledgment;
      const allowed = !!pay && payChildAllowed(phase, pay.phase, refundTrackable);
      if (pay && allowed) this.#writePay(phase, pay.parent, false, pay.counterBill);
      return allowed;
    }, otherwise);
  }

  backFromPayChild(phase: PayChildStep, otherwise?: () => void): boolean {
    return this.#payTook(() => this.#currentPay()?.phase === phase && this.#back(), otherwise);
  }

  dismissRefundApproval(): void {
    this.#payMove(() => {
      if (!this.#payLocked() && this.backFromPayChild("refund-approval")) return;
      // The prompt has already closed. A running refund keeps its own address and lock.
      this.retirePayChild("refund-approval");
      this.screen.closeRefundApprovalFromHistory();
    });
  }

  retirePayChild(phase: PayChildStep, next?: "split" | "items" | "pay"): void {
    this.#payMove(() => this.#retirePayChild(phase, next));
  }

  #retirePayChild(phase: PayChildStep, next?: "split" | "items" | "pay"): void {
    const pay = this.#currentPay();
    if (!pay || !isPayChild(pay.phase)) return;
    if (phase === "refund" && isDirectRefund(this.#steps, pay)) {
      this.#retirePayToOrder(pay.parent);
      return;
    }
    let retiring = pay.phase === phase;
    for (const [index, ancestor] of payAncestors(this.#steps, pay)) {
      if (retiring && (next === undefined || ancestor === next)) {
        this.#replacePayStep(pay, ancestor, index);
        return;
      }
      if (!isPayChild(ancestor) && ancestor !== "share") break;
      retiring ||= ancestor === phase;
    }
    if (retiring && next === undefined) this.#replacePayStep(pay, "pay");
  }

  #replacePayStep(pay: PayStep, phase: PayPhase, duplicate?: number): void {
    this.#writePay(phase, pay.parent, true, pay.counterBill);
    const step = this.#step();
    if (step) step.retiredParent = duplicate;
    if (pay.phase === "refund-acknowledgment" && phase !== pay.phase)
      this.host.renderRoot.querySelector("till-bill-pay-dialog")?.leavePayChild(pay.phase);
  }

  #childBack(destination: string): NavigationLeave | null {
    const pay = this.#currentPay();
    const step = this.#step();
    if (!pay) return tabs.basketBack(this.host, destination, this.screen.saveRound);
    if (!isPayChild(pay.phase) || !step) return null;
    // Saving can remove Refund and its parent after Back has already targeted that parent.
    const parent =
      pay.phase === "refund" && !this.host.renderRoot.querySelector("till-bill-refund-dialog")
        ? this.#steps.get(step.parent)?.payment
        : payChildParent(this.#steps, pay)?.[1];
    return parent ? payChildBack(this.host, destination, pay.phase, parent) : null;
  }

  #withinPay(): boolean {
    const href = navigationGuardFor(window)?.href;
    if (href === undefined || !this.#livePay) return false;
    const phase = this.read("till-payment");
    return withinPay(this.#steps, href, phase, this.#currentPay(), this.#step());
  }

  #payLocked(): boolean {
    if (this.#counterCollect() !== undefined && this.screen.counterBusy()) return true;
    return (
      !!this.#currentPay() && payDialogsLocked(this.host.renderRoot, this.read("till-payment"))
    );
  }

  dismissPay(surface: "table" | "counter"): void {
    this.#payMove(() => {
      this.#approvedPayTraversal = this.#currentPay() ? "close" : undefined;
      if (this.#backFromPay()) return;
      this.#approvedPayTraversal = undefined;
      this.screen.closePay(surface);
    });
  }

  #backFromPay(): boolean {
    const pay = this.#currentPay();
    if (!pay || pay.parent === pay.index) return false;
    this.#windowSteps.go(pay.parent - pay.index);
    return true;
  }

  settlePay(
    payOpen: boolean,
    receipt: SettlementDocument | null,
    ticketBill: string | undefined,
  ): void {
    this.#afterRemoval(() => this.#settlePay(payOpen, receipt, ticketBill));
  }

  #settlePay(
    payOpen: boolean,
    receipt: SettlementDocument | null,
    ticketBill: string | undefined,
  ): void {
    const pay = this.#currentPay();
    const collect = this.#counterCollect();
    if (!pay) {
      const page = collect && this.#steps.get(collect.index);
      if (!page || collect.billId !== ticketBill) return;
      if (receipt?.surface !== "counter" || receipt.keepsBasket) return;
      const current = () =>
        this.#counterCollect() === collect &&
        // Signing out restarts the count of entries, so the entry below is no longer known.
        collect.epoch === this.#position()?.epoch &&
        collect.billId === this.read("till-collect");
      this.#windowSteps.toPageEntry(current);
      this.#afterRemoval(() => {
        if (current()) this.#writePay("receipt", page.parent, true, collect.billId);
      });
      return;
    }
    if (pay.phase === "receipt") return;
    const surface = pay.counterBill === undefined ? "table" : "counter";
    const receiptFor = receipt?.surface === surface ? (receipt.returnTo ?? ticketBill) : undefined;
    if (
      receiptFor !== undefined &&
      (pay.counterBill ?? this.tableAddress()?.billId) === receiptFor
    ) {
      const parent = payReceiptParent(this.#steps, pay, receipt?.keepsBasket ? undefined : collect);
      this.#payMove(() => this.#writePay("receipt", parent, true, pay.counterBill));
    } else if (!payOpen) this.#payMove(() => this.#retirePay(pay.parent));
  }

  closePayReceipt(next: SettlementNext, done = false): void {
    this.#payMove(() => {
      const pay = this.#currentPay();
      if (pay?.phase === "receipt") {
        if (next === null && !done && this.#backFromPay()) return;
        this.#retirePay(pay.parent);
      }
      this.screen.closePayReceipt(next);
    });
  }

  retireCounterPayments(): void {
    this.#payMove(() => {
      const pay = this.#currentPay();
      if (pay?.phase === "payments" && pay.counterBill !== undefined)
        this.#retirePayToOrder(pay.parent);
    });
  }

  #retirePayToOrder(parent: number): void {
    this.#retirePay(parent);
    // The Counter tab can be the duplicate parent even when navigation did not record its step.
    const step = this.#step();
    const previous = this.#steps.get(parent);
    if (
      step &&
      parent > 0 &&
      (previous?.epoch !== step.epoch || previous.pathname !== step.pathname)
    )
      step.retiredParent = parent - 1;
  }

  #retirePay(parent: number): void {
    this.#livePay = undefined;
    this.#writeStep(noPayment, true, undefined, true);
    const step = this.#step();
    if (step) step.retiredParent = parent;
  }

  #skipRetiredStep(from: RoutePosition | undefined, to: Position | undefined): boolean {
    const toIndex = retiredStepTarget(this.#steps, from, to);
    if (toIndex === undefined || !from || !to) return false;
    const pay = this.#livePay;
    if (pay?.epoch === from.epoch && pay.index === from.index) {
      if (this.#step()?.route === from.route) {
        if (isPayChild(pay.phase)) this.#livePay = { ...pay, index: to.index };
      } else if (leavesRetiredPay(this.host, pay.phase, this.#steps.get(toIndex)?.payment)) {
        this.#approvedPayTraversal = "retired";
      }
    }
    this.#windowSteps.go(toIndex - to.index);
    return true;
  }

  /** Goes back to the entry before this one, or to the order's opening entry, or the latest with
   * `toRoute`; `otherwise` runs when this history holds no such entry. */
  back(toOpening = false, toRoute?: string, otherwise?: () => void): boolean {
    return this.#took(() => this.#back(toOpening, toRoute), otherwise);
  }

  #back(toOpening = false, toRoute?: string): boolean {
    const position = this.#position();
    const parent = backTarget(this.#steps, this.#step(), position, toOpening, toRoute);
    if (parent === undefined || !position) return false;
    // The app’s Floor action has already run the leave check.
    if (toOpening && this.#currentPay()) this.#approvedPayTraversal = "floor";
    this.#windowSteps.go(parent - position.index);
    return true;
  }

  #position(): Position | undefined {
    return navigationGuardFor(window)?.position;
  }

  #route(
    pane?: TablePane,
    phase = this.read("till-payment"),
    shown = this.read(windowKey),
  ): string {
    const table = this.tableAddress();
    if (table)
      return JSON.stringify([table.tableId, table.billId, pane ?? table.pane, phase, shown ?? 0]);
    const view = this.read("till-view");
    if (this.read(foundDocumentKey) !== null) return location.pathname;
    const collect = this.read("till-collect");
    const at = [this.read("till-tab"), this.read("till-zone"), view, collect, phase, shown];
    return collect === null && phase === null && shown === null ? (view ?? "") : JSON.stringify(at);
  }

  /** A window's step is the page's beneath it, so the till's own moves skip it, unless this history
   * did not record the page's. A rewritten one records that Back skips its copy. */
  #writeWindowStep(count: number, replace: boolean): void {
    const pay = replace && count === 0 ? this.#payBeneath() : undefined;
    if (pay) {
      // The rewritten step is Pay's entry from now on, and Back from it skips the old one.
      this.#writePay(pay.phase, pay.parent, true, pay.counterBill);
      const step = this.#step();
      if (step) step.retiredParent = pay.index;
      return;
    }
    const page =
      this.#step() ??
      (this.tableAddress() ? undefined : pageStep(this.#steps, this.#position(), this.#route()));
    this.#writeStep(
      { [windowKey]: count === 0 ? null : String(count) },
      replace,
      page && (page.opening ?? page.parent),
      true,
      page ? { retiredParent: replace ? page.parent : undefined } : false,
    );
  }

  #step(): Step | undefined {
    const position = this.#position();
    return position && historyStepAt(this.#steps, position, this.#route());
  }

  /** `record` false writes the entry without recording its step; `retiredParent` marks the
   * rewritten one's copy for Back to skip. */
  #writeStep(
    changes: Record<string, string | null>,
    replace: boolean,
    opening?: number,
    withinStep = false,
    record: false | { retiredParent?: number } = {},
  ): void {
    const before = this.#position();
    const step = this.#step();
    this.#writingWithinStep = withinStep;
    try {
      this.#write(changes, replace);
    } finally {
      this.#writingWithinStep = false;
    }
    const after = this.#position();
    if (!record || !before || !after || before.epoch !== after.epoch) return;
    if (after.index > before.index) {
      this.#steps.set(after.index, {
        epoch: after.epoch,
        route: this.#route(),
        pathname: location.pathname,
        parent: before.index,
        opening,
        foundDocument: changes[foundDocumentKey] ? true : undefined,
      });
    } else if (replace && step) {
      this.#steps.set(after.index, {
        ...step,
        route: this.#route(),
        pathname: location.pathname,
        payment: changes["till-payment"] === null ? undefined : step.payment,
        ...(record.retiredParent === undefined ? {} : { retiredParent: record.retiredParent }),
      });
    }
  }

  onHistory(): void {
    const from = this.#lastPosition;
    const position = this.#position();
    this.#lastPosition = position && { ...position, route: this.#route() };
    if (this.#writingUrl || this.#windowSteps.arrived()) return;
    const approvedPayTraversal = this.#approvedPayTraversal;
    this.#approvedPayTraversal = undefined;
    if (!this.screen.inShell()) {
      // History can return to a window's step after sign-out resets the guard's position.
      if (from && this.read(windowKey) !== null) this.#write(noWindow, true);
      return;
    }
    if (this.#payBeneath() || this.#fromPayWindow(from)) return this.#windowSteps.traversed();
    if (
      printAgainHistory(this.host, from, (key) => this.read(key)) ||
      this.#skipRetiredStep(from, position) ||
      this.#restoreFoundDocument(from, position)
    )
      return;
    const phase = this.read("till-payment");
    const pay = this.#livePay;
    const dialog = this.host.renderRoot.querySelector("till-bill-pay-dialog");
    // Reattaching the same live Pay keeps its form, but the new guard has no known parent entry.
    if (
      pay?.counterBill !== undefined &&
      phase !== "receipt" &&
      position &&
      from &&
      from.route === this.#lastPosition?.route &&
      from.epoch !== position.epoch
    ) {
      this.#livePay = { ...pay, ...position, parent: position.index };
      if (dialog && isPayChild(pay.phase)) {
        let leaving: PayPhase = pay.phase;
        for (const [, ancestor] of payAncestors(this.#steps, pay)) {
          if (!isPayChild(leaving)) break;
          leavePayChild(this.screen, dialog, leaving);
          leaving = ancestor;
        }
        if (isPayChild(leaving)) leavePayChild(this.screen, dialog, leaving);
        this.#writePay(
          isPayChild(leaving) ? "pay" : leaving,
          position.index,
          true,
          pay.counterBill,
        );
      }
      return;
    }
    const step = this.#step();
    const directRefund = pay !== undefined && isDirectRefund(this.#steps, pay);
    if (pay && directRefund && position?.epoch === pay.epoch) {
      if (position.index <= pay.parent) {
        this.screen.closeRefundFromHistory();
        if (position.index === pay.parent && phase === null) {
          this.#livePay = undefined;
          return;
        }
      }
    }
    // Forward can revisit a closed payment step while its order is still on screen.
    if (
      !pay &&
      (phase === "refund" || phase === "receipt" || phase === "payments") &&
      step &&
      from?.epoch === step.epoch &&
      from.index === step.parent &&
      from.route === this.#route(undefined, null)
    ) {
      this.#retirePayToOrder(step.parent);
      return;
    }
    const betweenPayScreens = phase === "pay" || phase === "split";
    if ((dialog || directRefund) && step && pay && position?.epoch === pay.epoch) {
      const leaving: PayChildStep[] = [];
      let child = pay.phase;
      for (const [index, ancestor] of payAncestors(this.#steps, pay)) {
        if (!isPayChild(child)) break;
        leaving.push(child);
        if (index === position.index && ancestor === phase) {
          this.#livePay = { ...pay, index, route: step.route, phase: ancestor };
          for (const closed of leaving) leavePayChild(this.screen, dialog, closed);
          const billId = this.screen.payingReopenedBill();
          if (pay.counterBill === undefined && billId !== undefined)
            this.#replacePayBill(this.#livePay, billId);
          return;
        }
        child = ancestor;
      }
      if (
        opensOverPay(phase) &&
        position.index > pay.index &&
        step.parent === pay.index &&
        pay.phase !== "receipt"
      ) {
        this.#replacePayStep(pay, pay.phase, pay.index);
        return;
      }
    }
    if (
      pay &&
      position?.epoch === pay.epoch &&
      position.index > pay.parent &&
      position.index < pay.index &&
      step
    ) {
      if (
        pay.phase === "receipt" &&
        (step?.payment !== undefined || this.read("till-collect") === pay.counterBill)
      ) {
        this.#windowSteps.go(pay.parent - position.index);
        return;
      }
      if (dialog && betweenPayScreens) {
        this.#livePay = { ...pay, index: position.index, route: step.route, phase };
        dialog.showSplit(phase === "split");
        return;
      }
    }
    this.#livePay = undefined;
    if (pay?.phase === "receipt") this.screen.closePayReceipt(null);
    // The explicit Floor action keeps a pending payment’s answer visible over the floor.
    if (approvedPayTraversal !== "floor")
      this.screen.closePay(pay?.counterBill === undefined ? "table" : "counter");
    if (phase !== null) this.#writeStep(noPayment, true, undefined, true);
    const collect = this.read("till-collect");
    const activeCollect = this.#counterCollect();
    // Find a bill can sit above a collect entry with a payment window of its own.
    if (
      activeCollect &&
      (position?.epoch !== activeCollect.epoch || position.index < activeCollect.index)
    ) {
      this.#liveCollect = undefined;
      this.screen.releaseCounterOrder(activeCollect.billId);
    }
    if (collect !== null && collect !== this.#counterCollect()?.billId)
      this.#writeStep(noCollect, true, undefined, true);
    if (this.hasTableAddress()) {
      const address = this.tableAddress();
      if (address) this.screen.restoreTable(address);
      else this.screen.replaceInvalidTable();
      this.#windowSteps.traversed();
    } else {
      // A phone's Counter restore gives up if the address changes while its zone loads.
      this.#windowSteps.traversed(true);
      void tabs.restoreTabPage(this.screen, this.host, this);
    }
  }

  openFoundDocument(changes: Record<string, string> = foundDocumentChanges): void {
    this.#afterRemoval(() => {
      const document = this.#step();
      this.#writeStep(changes, false, document?.foundDocument && document.parent, true);
    });
  }

  backFromFoundDocument(signingOut = false, otherwise?: () => void): boolean {
    return this.#took(() => {
      const step = this.#step();
      if (step?.foundDocument) return this.#back();
      return onFoundPrintAgain(step, (key) => this.read(key)) && this.#back(signingOut);
    }, otherwise);
  }

  retireFoundDocument(signingOut = false, otherwise?: () => void): boolean {
    return this.#took(() => {
      if (this.read(foundDocumentKey) === null) return false;
      if (signingOut && this.backFromFoundDocument(true))
        clearDocumentParentAfterBack(this.screen.activeTab, this);
      retireDocumentStep(this.#step(), this.host.isConnected, () =>
        this.#writeStep(noFoundDocument, true, undefined, true),
      );
      return true;
    }, otherwise);
  }

  #restoreFoundDocument(from: RoutePosition | undefined, to: Position | undefined): boolean {
    if (this.retireFoundDocument()) {
      this.restoreDestination();
      return true;
    }
    const step = from && historyStepAt(this.#steps, from, from.route);
    if (!step?.foundDocument) return false;
    this.screen.closeFoundDocument();
    if (to?.epoch !== step.epoch || to.index !== step.parent) return false;
    this.screen.setDrill({ kind: "find-bill" });
    return true;
  }

  #leaveCounterPaid(): void {
    if (this.screen.counterPaidOpen()) this.closePayReceipt(null, true);
  }

  /** The screen changes at once; the drill's step, recorded where the address lands, follows. */
  pushDrill(drill: Drill, replace = false): void {
    const { kind } = drill;
    const destination = isTillDestination(kind);
    if (destination && !this.screen.allowsDestination(kind)) return;
    this.#leaveCounterPaid();
    const changes = { "till-view": kind, "till-station": null, ...noOrder };
    if (destination) this.#windowSteps.toPageEntry(() => isTillDestination(this.read("till-view")));
    if (destination) this.#afterRemoval(() => this.#writeStep(changes, replace));
    this.screen.dismissStationChoices();
    diag.record("info", "nav", { screen: drill.kind });
    this.screen.setDrill(drill);
  }

  closeDrill(): void {
    this.#windowSteps.toPageEntry(() => isTillDestination(this.read("till-view")));
    this.#afterRemoval(() => {
      if (this.#back()) {
        this.screen.dismissStationChoices();
        this.screen.setDrill(undefined);
      } else this.popDrill(true);
    });
  }

  popDrill(replace = false): void {
    this.screen.dismissStationChoices();
    if (isTillDestination(this.screen.drill()?.kind)) this.writeUrl(noView, replace);
    diag.record("info", "nav", { screen: this.screen.activeTab() });
    this.screen.setDrill(undefined);
  }
}
