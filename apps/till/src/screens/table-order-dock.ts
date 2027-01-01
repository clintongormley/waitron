import { LitElement, html, nothing, type TemplateResult } from "lit";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableOrderPaySummary } from "./till-table-order-pay-summary.js";
import type { TableOrderDraftDishes } from "./till-table-order-draft-dishes.js";
import "../widgets/close-bill-dialog.js";
import { renderCloseEmailDialog } from "../widgets/invoice-email-dialog.js";
import { paidTableFoot, tableOrderFoot, waitingFoot } from "./table-order-foot-options.js";

function dockSize(dock: HTMLElement, height: number, beside: boolean): void {
  const size = Math.ceil(height);
  const style = dock.parentElement!.style;
  style.setProperty("--order-dock-size", `${beside ? 0 : size}px`);
  dock.dispatchEvent(
    new CustomEvent("order-dock-resized", { detail: size, bubbles: true, composed: true }),
  );
}

type PaidFoot = ReturnType<typeof paidTableFoot>;

export class TableOrderDock {
  #dockSizing?: ResizeObserver;
  #sizedDock?: HTMLElement;
  #sizedDockHolder?: HTMLElement;
  #sizedDockShown = false;
  #sizedDockWide = false;
  /** Where the dock's last height went, told 0 once the screen has left it. */
  #dockHeard?: ParentNode;

  constructor(
    private readonly screen: TillTableOrderScreen,
    private readonly options: {
      pay(): TableOrderPaySummary;
      dishes(): TableOrderDraftDishes;
      dragging(): boolean;
      selecting(): boolean;
      selected(line: OrderLine): boolean;
      reveal(): Promise<void>;
      onMenu(paid: PaidFoot): void;
      dispatch(type: string, detail: unknown): void;
    },
  ) {}

  connect(): void {
    this.#dockHeard = this.screen.parentNode ?? undefined;
  }

  disconnect(): void {
    this.screen.paidBill?.leave();
    this.#dockSizing?.disconnect();
    this.#dockSizing = undefined;
    this.#sizedDock = undefined;
    this.#dockHeard?.dispatchEvent(
      new CustomEvent("order-dock-resized", { detail: 0, bubbles: true, composed: true }),
    );
  }

  // The buttons can finish drawing after the dock was measured.
  async revealOpenRowAgain(): Promise<void> {
    const dock = this.#sizedDock;
    await Promise.all(
      [...(dock?.querySelectorAll("*") ?? [])].flatMap((node) =>
        node instanceof LitElement ? [node.updateComplete] : [],
      ),
    );
    if (dock?.isConnected) dockSize(dock, dock.getBoundingClientRect().height, this.screen.wide);
    await this.options.reveal();
  }

  // The basket can reveal a row before ResizeObserver reports the new height.
  measure(orderShown: boolean): void {
    const dock =
      this.screen.renderRoot.querySelector<HTMLElement>("[data-order-dock]") ?? undefined;
    const shown = this.screen.wide || orderShown;
    if (
      dock === this.#sizedDock &&
      shown === this.#sizedDockShown &&
      this.screen.wide === this.#sizedDockWide
    )
      return;
    this.#sizedDockShown = shown;
    this.#sizedDockWide = this.screen.wide;
    this.#dockSizing ??= new ResizeObserver((entries) => {
      const entry = entries.at(-1)!;
      dockSize(entry.target as HTMLElement, entry.borderBoxSize[0]!.blockSize, this.screen.wide);
    });
    if (dock !== this.#sizedDock) {
      if (this.#sizedDock !== undefined) this.#dockSizing.unobserve(this.#sizedDock);
      this.#sizedDockHolder?.style.removeProperty("--order-dock-size");
      this.#sizedDock = dock;
      this.#sizedDockHolder = dock?.parentElement ?? undefined;
      if (dock !== undefined) this.#dockSizing.observe(dock);
      else this.options.dispatch("order-dock-resized", 0);
    }
    if (dock !== undefined) dockSize(dock, dock.getBoundingClientRect().height, this.screen.wide);
  }

  readonly beforeReveal = (): void => {
    const dock = this.#sizedDock;
    if (dock?.isConnected && this.#sizedDockShown)
      dockSize(dock, dock.getBoundingClientRect().height, this.screen.wide);
  };

  render(draft: WorkingOrderStore | null, finishRefusal: TemplateResult | typeof nothing) {
    const sent = this.screen.sentSelection.active;
    const paid = paidTableFoot(this.screen, draft);
    const { paidBill, orderId } = this.screen;
    const closes = this.options.pay().closesBill(draft);
    const reopened = this.options.pay().reopenedFoot(draft) ?? this.options.pay().reopenFoot(draft);
    const step = orderId ? paidBill?.closeStep(orderId) : null;
    const balanceAtFoot = draft !== null || this.options.pay().footPays();
    const hasFoot =
      balanceAtFoot ||
      paid !== undefined ||
      closes ||
      !!reopened ||
      !!waitingFoot(this.screen, false);
    const docked = sent || hasFoot || finishRefusal !== nothing || this.screen.servedUndoPending;
    const sendHelp = draft !== null && !this.screen.tablePayFirst && draft.lineCount > 0;
    return {
      docked,
      foot: html`
        <slot name="served-undo"></slot>
        ${renderCloseEmailDialog(this.screen, (orderId && paidBill?.emailStep(orderId)) || null)}
        ${
          step
            ? html`<till-close-bill-dialog
                .step=${step}
                .tableName=${this.screen.tableHeading}
                .panelInset=${this.screen.orderPaneInset}
              ></till-close-bill-dialog>`
            : nothing
        }
        ${this.options.dishes().undoBar("order")} ${finishRefusal}
        ${!sent && balanceAtFoot ? this.options.pay().stillToPay(draft) : nothing}
        ${
          sent
            ? this.screen.sentSelection.foot()
            : !hasFoot
              ? nothing
              : this.options.dragging()
                ? html`<till-drag-bin data-draft-bin></till-drag-bin>`
                : draft !== null && this.options.selecting()
                  ? this.options.dishes().selectionFoot(draft, this.screen.footRefusals)
                  : this.#foot(draft, sendHelp, paid, closes)
        }
      `,
    };
  }

  openMenu(draft: WorkingOrderStore): void {
    if (this.screen.sentSelection.active || this.options.dragging() || this.options.selecting())
      return;
    if (this.screen.tablePayFirst && draft.lines.some(this.options.selected)) return;
    const paid = paidTableFoot(this.screen, draft);
    if (paid && (this.screen.busy || this.screen.newBillBusy)) return;
    this.options.onMenu(paid);
  }

  #foot(store: WorkingOrderStore | null, sendHelp: boolean, paid: PaidFoot, closes: boolean) {
    const { paidBill, orderId } = this.screen;
    return tableOrderFoot(this.screen, store, {
      finish: paid !== undefined,
      closes: closes
        ? {
            ...paidBill!.closes(orderId!),
            onPress: (way) => void paidBill!.press(orderId!, way),
          }
        : undefined,
      ...this.options.pay().footControls(store),
      help: sendHelp ? this.options.dishes().sendHelp() : undefined,
      selected: (line) => this.options.selected(line),
      remove: (draft) => this.options.dishes().payFirstRemoveButton(draft),
      draftActionsBusy: (draft) => this.options.dishes().draftActionsBusy(draft),
      sendable: (line) => this.options.dishes().draftSendable(line),
      sendDisabled: (draft) => this.options.dishes().sendAllDisabled(draft),
      sendLoading: (draft) => this.options.dishes().sendLoading(draft),
      onGuestPay: (order) => this.options.dispatch("pay-guest-order", order),
      onFinish: () => this.options.dispatch("finish-table", {}),
      onSend: () => store !== null && this.options.dishes().submitArrangement(store, false),
    });
  }
}
