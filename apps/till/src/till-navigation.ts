import {
  UrlStateController,
  leaveCoordinatorFor,
  navigationGuardFor,
  type NavigationLeave,
} from "@waitron/ui";
import type { LitElement } from "lit";
import type { BuiltInScreen } from "./built-in-screens.js";
import { diag } from "./diagnostics.js";
import { onFoundPrintAgain, printAgainHistory } from "./print-again-history.js";
import { isTillDestination, tillPath, type TillDestination } from "./navigation.js";
import {
  beforeDuplicateSteps,
  replacementRetiredParent,
  clearDocumentParentAfterBack,
  foundDocumentChanges,
  foundDocumentKey,
  foundDocumentRefund,
  backTarget,
  historyStepAt,
  isPayChild,
  opensOverPay,
  PAY_CHILD_FROM,
  isRefundPhase,
  noFoundDocument,
  retireDocumentStep,
  retiredStepTarget,
  replaceTableStep,
  type PayChildStep,
  type PayParent,
  type PayPhase,
  type PayRoot,
  type PayStep,
  type Position,
  type RoutePosition,
  type Step,
} from "./till-history-steps.js";
import type { Drill, SettlementDocument, SettlementNext } from "./state/till-app-types.js";

const noPayment = { "till-payment": null };
const noTable = { "till-table": null, "till-bill": null, "till-pane": null };
const noCollect = { "till-collect": null };
const noView = { "till-view": null, "till-station": null };
const noOrder = { ...noTable, ...noCollect, ...noPayment, ...noFoundDocument };

export type TablePane = "order" | "menu";
export interface TableAddress {
  tableId: string;
  billId: string;
  pane: TablePane;
}

interface TablePaneScreen extends HTMLElement {
  historyPane: TablePane;
  updateComplete: Promise<unknown>;
  showHistoryPane(pane: TablePane): Promise<void>;
}

interface TillNavigationScreen {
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
  restoreCounterZone(zone: string): void;
  restoreTab(tab: BuiltInScreen, counterFloor: boolean): void;
  restoreTable(address: TableAddress): void;
  replaceInvalidTable(): void;
  tableOpening(): boolean;
  payingReopenedBill(): string | undefined;
  collectingCounter(): string | undefined;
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

  constructor(
    private readonly host: LitElement,
    private readonly screen: TillNavigationScreen,
    private readonly leave: NavigationLeave,
  ) {
    const foundRefund = () =>
      this.read(foundDocumentKey) === null ? null : foundDocumentRefund(host);
    this.#url = new UrlStateController(host, () => this.onHistory(), {
      ...tillPath,
      leave: {
        ...leave,
        isDirty: () =>
          !this.#writingWithinStep &&
          this.#approvedPayTraversal === undefined &&
          (foundRefund() !== null ||
            this.#payLocked() ||
            (this.#childBack(location.href)?.isDirty() ?? (!this.#withinPay() && leave.isDirty()))),
        request: async (proceed, signal, destination) => {
          const refund = foundRefund();
          if (refund) {
            await refund.requestClose("navigation");
            return "kept";
          }
          if (this.#payLocked()) return "kept";
          const child = this.#childBack(destination);
          return (child ?? leave).request(proceed, signal, destination);
        },
      },
    });
  }

  read(key: string): string | null {
    return this.#url.read(key);
  }

  // Programmatic writes already apply their destination; only traversal restores it.
  writeUrl(changes: Record<string, string | null>, replace = false): void {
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

  setActiveTab(key: string | undefined, replace = false, retainDestination = false): void {
    const screen = this.screen;
    const from = screen.activeTab();
    const activeTab = screen.resolveScreen(key ?? null);
    if (!retainDestination) this.#leaveCounterPaid();
    screen.setActiveTab(activeTab);
    const handheld = screen.handheld();
    if (from === "floor" && activeTab === "counter" && !retainDestination) {
      screen.rememberFloorZone(this.read("till-zone"));
    }
    if (from === "floor" && activeTab !== "floor" && !(handheld && activeTab === "counter"))
      screen.stopFirstFloorRead();
    let zone: string | null | undefined;
    const changeCounterZone = !retainDestination && (!replace || this.read("till-zone") !== null);
    if (activeTab === "counter" && (handheld || changeCounterZone)) {
      zone = screen.counterZone();
    } else if (activeTab === "floor") {
      if (this.read("till-tab") === "counter") {
        zone = screen.floorReturnZone() ?? null;
      } else if (
        from !== "floor" &&
        !screen.floorAllZones() &&
        !(from === "counter" && retainDestination)
      ) {
        zone = screen.floorReturnZone();
      }
    }
    if (key !== undefined && key !== "order")
      this.writeUrl(
        {
          "till-tab": activeTab ?? null,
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
    this.writeUrl(
      {
        ...(this.tableAddress() === undefined ? noPayment : {}),
        ...(this.#counterCollect() === undefined ? noCollect : {}),
        ...noFoundDocument,
        "till-view": destination,
        "till-station": destination === "station" ? this.read("till-station") : null,
      },
      true,
    );
  }

  tableAddress(): TableAddress | undefined {
    const tableId = this.read("till-table");
    const billId = this.read("till-bill");
    const tab = this.read("till-tab");
    if (!tableId || !billId || (tab !== "floor" && tab !== "counter")) return undefined;
    return { tableId, billId, pane: this.read("till-pane") === "menu" ? "menu" : "order" };
  }

  hasTableAddress(): boolean {
    return (
      this.read("till-tab") === "order" ||
      Object.keys(noTable).some((key) => this.read(key) !== null)
    );
  }

  clearTable(tab: BuiltInScreen | undefined): void {
    const bill = this.#step();
    this.writeUrl({ "till-tab": tab ?? null, ...noView, ...noOrder }, true);
    replaceTableStep(this.#steps, bill, this.#position(), this.#route());
  }

  tableScreen(): TablePaneScreen | null {
    if (this.screen.tableOpening()) return null;
    return this.host.renderRoot.querySelector<TablePaneScreen>("till-table-order-screen");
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
    if (!current()) return;
    const pay = this.#currentPay();
    if (
      address === null &&
      pay &&
      pay.counterBill === undefined &&
      this.tableAddress()?.tableId === tableId &&
      this.screen.payingReopenedBill() === billId
    ) {
      this.#replacePayBill(pay, billId);
      return;
    }
    const pane =
      (this.screen.handheld() && !menuAfterSwitch
        ? (address?.pane ?? screen?.historyPane)
        : undefined) ?? "order";
    this.#openTable(tableId, billId, pane, address !== undefined);
    if (menuAfterSwitch && this.screen.handheld()) this.setPane("menu", false);
    if (address != null || menuAfterSwitch)
      await screen?.showHistoryPane(menuAfterSwitch ? "menu" : pane);
  }

  changePane(event: CustomEvent<{ pane: TablePane; push: boolean }>): void {
    const screen = this.tableScreen();
    if (!this.screen.handheld() || screen === null || !this.tableAddress()) return;
    const { pane, push } = event.detail;
    if (!push) {
      const step = this.#step();
      const parent = step && this.#steps.get(step.parent);
      if (
        pane === "order" &&
        parent &&
        parent.epoch === step.epoch &&
        parent.route === this.#route(pane) &&
        !this.leave.isDirty() &&
        this.back()
      )
        return;
      this.setPane(pane, true);
      return;
    }
    event.preventDefault();
    this.setPane(pane, false);
    if (this.tableAddress()?.pane === pane) void screen.showHistoryPane(pane);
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
    if (this.read("till-tab") !== "counter") return;
    const previous = this.read("till-collect");
    if (previous !== billId)
      this.#writeStep({ "till-collect": billId, ...noPayment }, previous !== null, undefined, true);
    const position = this.#position();
    if (position && this.read("till-collect") === billId)
      this.#liveCollect = { ...position, billId };
  }

  #counterCollect(): (Position & { billId: string }) | undefined {
    const collect = this.#liveCollect;
    return collect?.billId === this.screen.collectingCounter() ? collect : undefined;
  }

  backFromCounterCollect(): boolean {
    const collect = this.#counterCollect();
    return collect !== undefined && this.read("till-collect") === collect.billId && this.back();
  }

  openPay(billId: string, surface: "table" | "counter", phase: PayRoot = "pay"): void {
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
    this.#writeStep({ "till-payment": phase }, replace, this.#step()?.opening, true);
    const position = this.#position();
    if (position && this.read("till-payment") === phase) {
      this.#livePay = { ...position, route: this.#route(), parent, phase, counterBill };
      const step = this.#step();
      if (step) step.payment = phase;
    }
  }

  #currentPay(): PayStep | undefined {
    const pay = this.#livePay;
    const position = this.#position();
    return pay?.epoch === position?.epoch &&
      pay?.index === position?.index &&
      pay?.route === this.#route()
      ? pay
      : undefined;
  }

  payVisitGuard(): () => boolean {
    const pay = this.#currentPay();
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

  enterSplit(): boolean {
    const pay = this.#currentPay();
    if (pay?.phase === "share") return this.back();
    if (pay?.phase === "pay") this.#writePay("split", pay.parent, false, pay.counterBill);
    return false;
  }

  leaveSplit(): boolean {
    return this.read("till-payment") === "split" && this.back();
  }

  startShare(): void {
    const pay = this.#currentPay();
    if (pay?.phase === "split") this.#writePay("share", pay.parent, false, pay.counterBill);
  }

  enterPayChild(phase: PayChildStep): boolean {
    const pay = this.#currentPay();
    if (!pay) return false;
    const from = pay.phase;
    if (phase === "refund-approval") {
      if (from !== "refund") return false;
      this.#writePay(phase, pay.parent, false, pay.counterBill);
      return true;
    }
    if (
      phase === "refund" &&
      from !== "payments" &&
      (!this.#step() ||
        !this.host.renderRoot.querySelector("till-bill-pay-dialog")?.canTrackRefundAcknowledgment)
    )
      return false;
    const refundView = phase === "refund" || phase === "refund-acknowledgment";
    const refundFromOtherPhase =
      refundView &&
      (from === "payments" ||
        from === "confirm" ||
        from === "items-review" ||
        from === "amount-review" ||
        from === "second-card" ||
        from === "paid");
    if (
      (refundView || phase === "paid") &&
      from !== "pay" &&
      from !== "share" &&
      !refundFromOtherPhase
    )
      return false;
    const allowed = PAY_CHILD_FROM[phase]
      ? PAY_CHILD_FROM[phase].includes(from)
      : phase === "confirm"
        ? from === "cash" || from === "other-card"
        : phase === "qr"
          ? from === "confirm" || from === "pay" || from === "second-card"
          : from === "pay" ||
            from === "share" ||
            from === "items-review" ||
            from === "amount-review" ||
            refundFromOtherPhase ||
            (phase === "second-card" && from === "other-card");
    if (allowed) this.#writePay(phase, pay.parent, false, pay.counterBill);
    return allowed;
  }

  backFromPayChild(phase: PayChildStep): boolean {
    return this.#currentPay()?.phase === phase && this.back();
  }

  dismissRefundApproval(): void {
    if (!this.#payLocked() && this.backFromPayChild("refund-approval")) return;
    // The prompt has already closed. A running refund keeps its own address and lock.
    this.retirePayChild("refund-approval");
    this.screen.closeRefundApprovalFromHistory();
  }

  #childParent(pay: PayStep, index = pay.index): PayParent | undefined {
    const step = this.#steps.get(index);
    if (step?.epoch !== pay.epoch) return;
    const parentIndex = this.#payParentIndex(step);
    const parent = this.#steps.get(parentIndex);
    if (parent?.epoch === pay.epoch && parent.payment !== undefined)
      return [parentIndex, parent.payment];
  }

  #payParentIndex(step: Step): number {
    return step.retiredParent === undefined
      ? step.parent
      : beforeDuplicateSteps(this.#steps, step.retiredParent, step);
  }

  #isDirectRefund(pay: PayStep): boolean {
    if (!isRefundPhase(pay.phase)) return false;
    const index = pay.phase === "refund-approval" ? this.#childParent(pay)?.[0] : pay.index;
    const step = index === undefined ? undefined : this.#steps.get(index);
    return step !== undefined && this.#payParentIndex(step) === pay.parent;
  }

  *#payAncestors(pay: PayStep): IterableIterator<PayParent> {
    for (let parent = this.#childParent(pay); parent; parent = this.#childParent(pay, parent[0]))
      yield parent;
  }

  retirePayChild(phase: PayChildStep, next?: "split" | "items" | "pay"): void {
    const pay = this.#currentPay();
    if (!pay || !isPayChild(pay.phase)) return;
    if (phase === "refund" && this.#isDirectRefund(pay)) {
      this.#retirePayToOrder(pay.parent);
      return;
    }
    let retiring = pay.phase === phase;
    for (const [index, ancestor] of this.#payAncestors(pay)) {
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
    if (!pay || !isPayChild(pay.phase) || !step) return null;
    const phase = pay.phase;
    const refund =
      phase === "refund" && this.host.renderRoot.querySelector("till-bill-refund-dialog");
    // Saving can remove Refund and its parent after Back has already targeted that parent.
    const parent =
      phase === "refund" && !refund
        ? this.#steps.get(step.parent)?.payment
        : this.#childParent(pay)?.[1];
    if (!parent) return null;
    const from = new URL(navigationGuardFor(window)!.href).pathname;
    if (new URL(destination).pathname !== from.slice(0, -phase.length) + parent) return null;
    if (isRefundPhase(phase)) {
      if (phase === "refund" && parent === "payments") return null;
      const scope =
        phase === "refund" ? refund : this.host.renderRoot.querySelector("[data-refund-approval]");
      const scopes = scope ? [scope] : [];
      const leave = leaveCoordinatorFor(this.host);
      if (!leave) return null;
      return {
        isDirty: () => leave.isDirty(scopes),
        request: (proceed, signal) =>
          leave.request({ scopes, reason: "navigation", proceed, signal }),
      };
    }
    const dialog = this.host.renderRoot.querySelector("till-bill-pay-dialog");
    return (
      dialog && {
        isDirty: () => dialog.payChildNeedsLeave(phase),
        request: (proceed, signal) => dialog.requestPayChildBack(phase, proceed, signal),
      }
    );
  }

  #leavePayChild(
    dialog: HTMLElementTagNameMap["till-bill-pay-dialog"] | null,
    phase: PayChildStep,
  ): void {
    if (phase === "refund") this.screen.closeRefundFromHistory();
    else if (phase === "refund-approval") this.screen.closeRefundApprovalFromHistory();
    else dialog?.leavePayChild(phase);
  }

  #withinPay(): boolean {
    const guard = navigationGuardFor(window);
    if (!guard || !this.#livePay) return false;
    const from = new URL(guard.href).pathname;
    const parent = from.slice(0, from.lastIndexOf("/") + 1);
    const phase = this.read("till-payment");
    const pay = this.#currentPay();
    const step = this.#step();
    const previous = pay && this.#steps.get(pay.index - 1);
    const next = pay && this.#steps.get(pay.index + 1);
    return (
      (phase === "share" && location.pathname === parent + "split") ||
      (phase === "split" && location.pathname === parent + "pay") ||
      (pay !== undefined &&
        step?.retiredParent !== undefined &&
        step.retiredParent < pay.index - 1 &&
        previous?.epoch === pay.epoch &&
        previous.pathname === location.pathname) ||
      (opensOverPay(phase) &&
        step?.retiredParent !== undefined &&
        (location.pathname === from ||
          (phase === "items" &&
            location.pathname.startsWith(parent) &&
            isPayChild(location.pathname.slice(parent.length))))) ||
      (pay !== undefined &&
        pay.phase !== "receipt" &&
        next?.epoch === pay.epoch &&
        next.parent === pay.index &&
        opensOverPay(next.payment) &&
        location.pathname === parent + next.payment)
    );
  }

  #payLocked(): boolean {
    if (this.#counterCollect() !== undefined && this.screen.counterBusy()) return true;
    if (!this.#currentPay()) return false;
    const bill = this.host.renderRoot.querySelector("till-bill-pay-dialog");
    const presented = this.host.renderRoot.querySelector("till-presented-pay-dialog");
    const found = this.host.renderRoot.querySelector("till-find-bill-dialog");
    return !!(
      bill?.busy ||
      ((isRefundPhase(this.read("till-payment")) || bill?.paymentsOnly) &&
        this.host.renderRoot.querySelector("till-bill-refund-dialog")?.busy) ||
      (!bill?.paymentsOnly && bill?.confirmationLocked) ||
      presented?.busy ||
      presented?.confirmation ||
      found?.busy ||
      found?.unconfirmed
    );
  }

  dismissPay(surface: "table" | "counter"): void {
    this.#approvedPayTraversal = this.#currentPay() ? "close" : undefined;
    if (this.#backFromPay()) return;
    this.#approvedPayTraversal = undefined;
    this.screen.closePay(surface);
  }

  #backFromPay(): boolean {
    const pay = this.#currentPay();
    if (!pay || pay.parent === pay.index) return false;
    history.go(pay.parent - pay.index);
    return true;
  }

  settlePay(
    payOpen: boolean,
    receipt: SettlementDocument | null,
    ticketBill: string | undefined,
  ): void {
    const pay = this.#currentPay();
    if (!pay) {
      const collect = this.#counterCollect()?.billId;
      if (
        collect !== undefined &&
        collect === ticketBill &&
        collect === this.read("till-collect") &&
        receipt?.surface === "counter" &&
        !receipt.keepsBasket
      ) {
        const step = this.#step();
        if (step) this.#writePay("receipt", step.parent, true, collect);
      }
      return;
    }
    if (pay.phase === "receipt") return;
    const surface = pay.counterBill === undefined ? "table" : "counter";
    const receiptFor = receipt?.surface === surface ? (receipt.returnTo ?? ticketBill) : undefined;
    if (
      receiptFor !== undefined &&
      (pay.counterBill ?? this.tableAddress()?.billId) === receiptFor
    ) {
      const collect = this.#counterCollect();
      const parent =
        receipt?.keepsBasket !== true &&
        collect?.billId === pay.counterBill &&
        collect?.index === pay.parent
          ? this.#steps.get(collect.index)?.parent
          : undefined;
      this.#writePay("receipt", parent ?? pay.parent, true, pay.counterBill);
    } else if (!payOpen) this.#retirePay(pay.parent);
  }

  closePayReceipt(next: SettlementNext, done = false): void {
    const pay = this.#currentPay();
    if (pay?.phase === "receipt") {
      if (next === null && !done && this.#backFromPay()) return;
      this.#retirePay(pay.parent);
    }
    this.screen.closePayReceipt(next);
  }

  retireCounterPayments(): void {
    const pay = this.#currentPay();
    if (pay?.phase === "payments" && pay.counterBill !== undefined)
      this.#retirePayToOrder(pay.parent);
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
      } else if (
        pay.phase === "refund" ||
        pay.phase === "items" ||
        (pay.phase === "items-review" && this.#steps.get(toIndex)?.payment === "items") ||
        (pay.phase === "share" && this.#steps.get(toIndex)?.payment === "split") ||
        (pay.phase === "cash" &&
          this.host.renderRoot.querySelector("till-bill-pay-dialog")?.payChildNeedsLeave("cash") ===
            false)
      ) {
        this.#approvedPayTraversal = "retired";
      }
    }
    history.go(toIndex - to.index);
    return true;
  }

  back(toOpening = false, toRoute?: string): boolean {
    const position = this.#position();
    const parent = backTarget(this.#steps, this.#step(), position, toOpening, toRoute);
    if (parent === undefined || !position) return false;
    // The app’s Floor action has already run the leave check.
    if (toOpening && this.#currentPay()) this.#approvedPayTraversal = "floor";
    history.go(parent - position.index);
    return true;
  }

  #position(): Position | undefined {
    return navigationGuardFor(window)?.position;
  }

  #route(pane?: TablePane, phase = this.read("till-payment")): string {
    const table = this.tableAddress();
    if (table) return JSON.stringify([table.tableId, table.billId, pane ?? table.pane, phase]);
    const view = this.read("till-view");
    if (this.read(foundDocumentKey) !== null) return location.pathname;
    const collect = this.read("till-collect");
    return collect === null && phase === null
      ? (view ?? "")
      : JSON.stringify([this.read("till-tab"), this.read("till-zone"), view, collect, phase]);
  }

  #step(): Step | undefined {
    const position = this.#position();
    return position && historyStepAt(this.#steps, position, this.#route());
  }

  #writeStep(
    changes: Record<string, string | null>,
    replace: boolean,
    opening?: number,
    withinStep = false,
  ): void {
    const before = this.#position();
    const step = this.#step();
    this.#writingWithinStep = withinStep;
    try {
      this.writeUrl(changes, replace);
    } finally {
      this.#writingWithinStep = false;
    }
    const after = this.#position();
    if (!before || !after || before.epoch !== after.epoch) return;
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
      });
    }
  }

  onHistory(): void {
    const from = this.#lastPosition;
    const position = this.#position();
    this.#lastPosition = position && { ...position, route: this.#route() };
    if (this.#writingUrl) return;
    const approvedPayTraversal = this.#approvedPayTraversal;
    this.#approvedPayTraversal = undefined;
    if (!this.screen.inShell()) return;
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
        for (const [, ancestor] of this.#payAncestors(pay)) {
          if (!isPayChild(leaving)) break;
          this.#leavePayChild(dialog, leaving);
          leaving = ancestor;
        }
        if (isPayChild(leaving)) this.#leavePayChild(dialog, leaving);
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
    const directRefund = pay !== undefined && this.#isDirectRefund(pay);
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
      for (const [index, ancestor] of this.#payAncestors(pay)) {
        if (!isPayChild(child)) break;
        leaving.push(child);
        if (index === position.index && ancestor === phase) {
          this.#livePay = { ...pay, index, route: step.route, phase: ancestor };
          for (const closed of leaving) this.#leavePayChild(dialog, closed);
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
        history.go(pay.parent - position.index);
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
      return;
    }
    if (this.read("till-tab") === "counter") {
      const zone = this.read("till-zone");
      if (zone !== null && this.screen.canOpenCounterZone(zone)) {
        this.screen.restoreCounterZone(zone);
        return;
      }
      if (this.screen.handheld()) {
        this.screen.restoreTab("floor", false);
        return;
      }
    }
    const key = this.requestedTab();
    if (key !== undefined) this.screen.restoreTab(key, key === "counter");
  }

  openFoundDocument(changes: Record<string, string> = foundDocumentChanges): void {
    const document = this.#step();
    this.#writeStep(changes, false, document?.foundDocument && document.parent, true);
  }
  backFromFoundDocument(signingOut = false): boolean {
    const step = this.#step();
    if (step?.foundDocument) return this.back();
    return onFoundPrintAgain(step, (key) => this.read(key)) && this.back(signingOut);
  }

  retireFoundDocument(signingOut = false): boolean {
    if (this.read(foundDocumentKey) === null) return false;
    if (signingOut && this.backFromFoundDocument(true))
      clearDocumentParentAfterBack(this.screen.activeTab, this);
    retireDocumentStep(this.#step(), this.host.isConnected, () =>
      this.#writeStep(noFoundDocument, true, undefined, true),
    );
    return true;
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

  pushDrill(drill: Drill, replace = false): void {
    const { kind } = drill;
    const destination = isTillDestination(kind);
    if (destination && !this.screen.allowsDestination(kind)) return;
    this.#leaveCounterPaid();
    if (destination) {
      this.#writeStep({ "till-view": kind, "till-station": null, ...noOrder }, replace);
    }
    this.screen.dismissStationChoices();
    diag.record("info", "nav", { screen: drill.kind });
    this.screen.setDrill(drill);
  }

  closeDrill(): void {
    if (this.back()) {
      this.screen.dismissStationChoices();
      this.screen.setDrill(undefined);
    } else this.popDrill(true);
  }

  popDrill(replace = false): void {
    this.screen.dismissStationChoices();
    if (isTillDestination(this.screen.drill()?.kind)) this.writeUrl(noView, replace);
    diag.record("info", "nav", { screen: this.screen.activeTab() });
    this.screen.setDrill(undefined);
  }
}
