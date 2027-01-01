import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { styleMap } from "lit/directives/style-map.js";
import { compareDecimal, decimal } from "@waitron/shared";
import { formMessage, type WtRowActions } from "@waitron/ui";
import type { PartyBill } from "../api/floor-api.js";
import type { MealEndUnservedDish } from "../api/meal-end-types.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import {
  billLabel,
  billName,
  emptyOpenBill,
  finishBlocker,
  moneyMoves,
  overpaidOf,
  owing,
  printBillOffered,
  reopenedUnsettled,
  shownBills,
} from "../state/bill-state.js";
import "../widgets/bill-code-sheet.js";
import { servableDishes, serveListed } from "../widgets/dish-format.js";
import { focusIn } from "../widgets/focus-in.js";
import { invoiceFallbackNote } from "../widgets/invoice-fallback-note.js";
import type { StringKey } from "../i18n/strings.js";
import type { AdjustTarget } from "../state/adjust-target.js";
import type { ReopenedFoot } from "../widgets/order-foot.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { setMenuDiscountPicker, type SetMenuDiscountChoice } from "./table-set-menu-discount.js";
import { billActionRow } from "./order-bill-sheet.js";
import { orderSheetPlacement } from "./table-action-panel-placement.js";
import {
  billActions,
  correctedToZero,
  discountBillRow,
  isPaid,
  reopensInPlace,
} from "./table-bill-controls.js";
import { tableBillPrintPanel } from "./table-bill-print-panel.js";
import type { ServeLinesDetail } from "./table-service-details.js";
import type { TableOrderActionWindow } from "./till-table-order-action-window.js";
import type { TableOrderPaySummary } from "./till-table-order-pay-summary.js";
import type {
  ActionVerb,
  MealEndDeclinedDetail,
  TillTableOrderScreen,
} from "./till-table-order-screen.js";

interface BillDocumentOptions {
  readonly host: TillTableOrderScreen;
  readonly pay: TableOrderPaySummary;
  readonly actionWindow: TableOrderActionWindow;
  readonly draftStore: WorkingOrderStore | null;
  placeOrderPanels(): void;
  fromMenu(event: Event, choose: () => void): void;
  movable(): boolean;
  adjustable(): boolean;
  openBillNaming(): void;
  discount(target: AdjustTarget): void;
  setMenusToDiscount(): readonly SetMenuDiscountChoice[];
  discountSetMenu(lineId: string, name: string): void;
  removeDraftLines(store: WorkingOrderStore, lines: readonly OrderLine[]): void;
  serveRefused(): boolean;
  dispatch(type: string, detail: unknown): void;
}

export class TableOrderBillDocuments {
  constructor(private readonly options: BillDocumentOptions) {}

  closeStaleDiscountPicker(): void {
    const active = (this.options.host.renderRoot as ShadowRoot).activeElement;
    const picker = active?.closest("[data-set-menu-discount-picker]");
    if (picker === null || picker === undefined) return;
    const choices = this.options.setMenusToDiscount();
    const focusedMenu = active
      ?.closest("[data-discount-menu-key]")
      ?.getAttribute("data-discount-menu-key");
    if (
      choices.length === 0 ||
      (focusedMenu != null && !choices.some(({ menu }) => menu.key === focusedMenu))
    )
      picker.closest<WtRowActions>("[data-table-menu]")?.hide({ restoreFocus: true });
  }

  actions(shown: PartyBill, tableMenu: TemplateResult, newBill: TemplateResult): TemplateResult {
    const { host } = this.options;
    const action = (name: string, key: StringKey, choose: () => void) =>
      billActionRow(key, (event) => this.options.fromMenu(event, choose), { action: name });
    const verb = (name: ActionVerb, key: StringKey) =>
      action(name, key, () => this.options.actionWindow.chooseVerb(name));
    const { invoice, receipt, reopen } = this.items(shown);
    const live = shown.cancelled !== true;
    const empty = this.#empty(shown);
    // Closing never frees the table, so the party's only bill is not offered; the server refuses it
    // too (`bill.last_bill`, apps/server/src/bill-close.ts).
    const closable = empty && shownBills(host.bills).length > 1;
    const rows: (TemplateResult | typeof nothing)[] = [
      this.printOffered(shown)
        ? billActionRow(
            "bill.print",
            (event) =>
              this.options.fromMenu(event, () =>
                this.options.dispatch("end-meal", { workingOrderId: shown.workingOrderId }),
              ),
            { action: "print-bill", direct: true, disabled: host.busy || host.billPrintPending },
          )
        : nothing,
      invoice,
      receipt,
      this.#showsCode(shown)
        ? action("show-code", "table.show_bill_code", () => this.#setCodeBill(shown.workingOrderId))
        : nothing,
      newBill,
      live && shown.status === "open" && !empty
        ? verb("move-dishes", "table.action_move_dishes")
        : nothing,
      live &&
      shown.status === "open" &&
      !shown.reopened &&
      this.options.actionWindow.otherBills().length > 0
        ? verb("merge", "table.action_merge_bills")
        : nothing,
      live && this.options.movable() ? verb("move-bill", "table.action_move_bill") : nothing,
      billActionRow(
        "table.action_name_bill",
        (event) => this.options.fromMenu(event, () => this.options.openBillNaming()),
        { action: "name-bill", value: shown.billName ?? "" },
      ),
      this.options.adjustable() && host.lines.length > 0
        ? discountBillRow(
            billName(host.billPanelPartyName, shown),
            this.options.pay.store!.total,
            (event, target) => this.options.fromMenu(event, () => this.options.discount(target)),
          )
        : nothing,
      setMenuDiscountPicker(
        this.options.setMenusToDiscount(),
        this.options.fromMenu,
        this.options.discountSetMenu,
      ),
      live ? reopen : nothing,
      closable
        ? billActionRow(
            "table.action_close_bill",
            (event) =>
              this.options.fromMenu(event, () =>
                this.options.dispatch("close-bill", { workingOrderId: shown.workingOrderId }),
              ),
            { action: "close-bill", direct: true, disabled: host.busy },
          )
        : nothing,
      live ? this.closeWithoutPaying(shown) : nothing,
    ];
    return billActions(
      shown,
      tableMenu,
      rows,
      () => this.options.placeOrderPanels(),
      this.options.pay.payAmount(this.options.draftStore),
      this.options.pay.balanceShown(),
      this.options.host.party,
    );
  }

  #empty(shown: PartyBill): boolean {
    const drafted = this.options.draftStore?.lines.length ?? 0;
    return emptyOpenBill(shown, this.options.host.lines.length, drafted);
  }

  /** The bill whose code is on screen. */
  #codeBill: string | undefined;

  #setCodeBill(workingOrderId?: string): void {
    this.#codeBill = workingOrderId;
    this.options.host.requestUpdate();
  }

  #showsCode(shown: PartyBill): boolean {
    const { host } = this.options;
    return (
      owing(shown) &&
      shown.cancelled !== true &&
      !shown.leftUnpaid &&
      !this.#empty(shown) &&
      host.zones.some((zone) => zone.id === host.zoneId && zone.showsBillCodes)
    );
  }

  #codeSheet(): TemplateResult | typeof nothing {
    const { host } = this.options;
    const shown =
      this.#codeBill === host.orderId
        ? host.bills.find((bill) => bill.workingOrderId === this.#codeBill)
        : undefined;
    if (shown === undefined || !this.#showsCode(shown)) {
      this.#codeBill = undefined;
      return nothing;
    }
    return html`<till-bill-code-sheet
      style=${styleMap(orderSheetPlacement(host.orderSheetInsets))}
      .api=${host.api}
      .partyId=${shown.partyId}
      .billId=${shown.workingOrderId}
      .table=${host.tableHeading}
      .bill=${billLabel(shown)}
      @wt-step-sheet-dismiss=${() => this.#setCodeBill()}
    ></till-bill-code-sheet>`;
  }

  /** With a dish sent, opens Close without paying; with none, takes every unsent dish off at once,
   * with Undo. */
  closeWithoutPaying(shown: PartyBill): TemplateResult | typeof nothing {
    const store = this.options.draftStore;
    const unsent = store?.lines ?? [];
    if (
      !owing(shown) ||
      shown.leftUnpaid ||
      shown.reopened ||
      (this.options.host.lines.length === 0 && unsent.length === 0)
    )
      return nothing;
    const choose =
      this.options.host.lines.length > 0
        ? () =>
            this.options.dispatch("close-without-paying", { workingOrderId: shown.workingOrderId })
        : () => this.options.removeDraftLines(store!, unsent);
    return billActionRow(
      "close_without_paying.title",
      (event) => this.options.fromMenu(event, choose),
      { action: "close-without-paying" },
    );
  }

  /** Finish table's refusal while a bill is unpaid, naming the bill {@link finishBlocker} picks. */
  finishRefusal(): TemplateResult | typeof nothing {
    const { host } = this.options;
    if (host.party === null || !host.finishRefused) return nothing;
    const firstUnpaid = finishBlocker(shownBills(host.bills), host.orderId);
    if (firstUnpaid !== undefined && overpaidOf(firstUnpaid) !== null) return nothing;
    return html`<div class="finish-refusal" data-finish-refusal>
      ${formMessage(codeMessage("party.bill_outstanding"))}
      <div class="finish-refusal-actions">
        ${
          firstUnpaid === undefined
            ? nothing
            : html`<wt-button
                  variant="primary"
                  data-take-payment
                  @click=${() =>
                    this.options.dispatch("take-payment", {
                      workingOrderId: firstUnpaid.workingOrderId,
                    })}
                >
                  ${t("table.take_payment")}
                </wt-button>
                ${
                  this.printOffered(firstUnpaid)
                    ? html`<wt-button
                        data-print-bill
                        .disabled=${host.busy || host.billPrintPending}
                        @click=${() =>
                          this.options.dispatch("end-meal", {
                            workingOrderId: firstUnpaid.workingOrderId,
                            showFirst: true,
                          })}
                      >
                        ${t("bill.print")}
                      </wt-button>`
                    : this.#closesReopened(firstUnpaid)
                      ? html`<wt-button
                          data-close-bill
                          .disabled=${host.busy || host.billPrintPending}
                          @click=${() =>
                            void host.paidBill!.closeShowing(firstUnpaid.workingOrderId)}
                        >
                          ${t("bill_pay.close")}
                        </wt-button>`
                      : nothing
                }`
        }
      </div>
    </div>`;
  }

  /** Whether this person may close `bill` now, reopened with money left to pay or give back. */
  #closesReopened(bill: PartyBill): boolean {
    const { host } = this.options;
    return (
      host.paidBill !== undefined &&
      reopenedUnsettled(bill) &&
      host.takesPayment &&
      !this.#paymentUnanswered(bill.workingOrderId) &&
      (bill.workingOrderId !== host.orderId || !moneyMoves(this.options.pay.balanceShown()))
    );
  }

  /** Close, at the order's foot of a reopened bill still to be settled. */
  reopenedFoot(bill: PartyBill): ReopenedFoot | undefined {
    if (!this.#closesReopened(bill)) return undefined;
    const { host } = this.options;
    const id = bill.workingOrderId;
    return {
      waiting: host.busy || host.billPrintPending || host.paidBill!.buttons(id).waiting,
      onPress: () => void host.paidBill!.press(id, "close"),
    };
  }

  /** Reopen bill at the order's foot, on a closed bill with money still owed. */
  reopenFoot(bill: PartyBill): ReopenedFoot | undefined {
    const { host } = this.options;
    if (
      bill.status !== "settled" ||
      compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0 ||
      !this.#reopens(bill)
    )
      return undefined;
    return {
      waiting: host.busy,
      onPress: () =>
        this.options.dispatch("split-after-print-bill", { workingOrderId: bill.workingOrderId }),
    };
  }

  #reopens(bill: PartyBill): boolean {
    return (
      this.options.host.takesPayment &&
      bill.receiptAvailable === true &&
      (bill.status === "placed" ||
        (isPaid(bill) &&
          !bill.leftUnpaid &&
          !correctedToZero(bill, this.options.pay.balanceShown())))
    );
  }

  /** The till reads the payments awaiting an answer of the bill on screen only. */
  #paymentUnanswered(billId: string): boolean {
    const { host } = this.options;
    return (
      billId === host.orderId && (host.paymentConfirmation !== undefined || host.billPaymentHeld)
    );
  }

  /** The till reads the dishes of the bill on screen only. */
  printOffered(bill: PartyBill): boolean {
    const { host } = this.options;
    const onScreen = bill.workingOrderId === host.orderId;
    return printBillOffered(bill, host.deviceEquipment, {
      dishes: onScreen ? host.lines.length : undefined,
      paymentUnanswered: this.#paymentUnanswered(bill.workingOrderId),
      printsReceipts: host.canPrintReceipt,
      takesPayment: host.takesPayment,
    });
  }

  outcome(): TemplateResult | typeof nothing {
    const { host } = this.options;
    const shown = host.mealEnd;
    if (shown === null) return nothing;
    if ("printed" in shown)
      return html`<p class="bill-printed" role="status" data-bill-printed>${t("bill.issued")}</p>
        ${invoiceFallbackNote(shown.fallback, true)}`;
    return nothing;
  }

  windows(): TemplateResult {
    return html`${this.#printChoice()} ${this.#codeSheet()}`;
  }

  #printChoice() {
    const { host } = this.options;
    const shown = host.mealEnd;
    if (shown === null || "printed" in shown) return nothing;
    const servable = servableDishes(shown.unserved, host.canMarkServed);
    const bill = host.bills.find((row) => row.workingOrderId === shown.workingOrderId);
    const notice =
      (bill?.recipient ?? null) !== null
        ? t("meal_end.unserved_full_invoice")
        : servable.length === 0
          ? t("meal_end.unserved_no_mark")
          : codeMessage("meal_end.unserved_dishes");
    return keyed(
      shown.pressNumber,
      tableBillPrintPanel({
        subtitle:
          bill === undefined ? host.tableHeading : `${host.tableHeading} · ${billLabel(bill)}`,
        notice,
        dishes: shown.unserved,
        refusal: host.mealEndRefusal,
        servedToast: host.mealEndServedToast,
        markServed:
          servable.length === 0
            ? undefined
            : {
                disabled: host.busy || host.groupCommandBusy || host.currentOrdersUnread,
                send: () => this.#markListedServed(servable),
              },
        printAnyway: {
          disabled: host.busy || host.billPrintPending,
          send: () =>
            this.options.dispatch("end-meal", {
              workingOrderId: shown.workingOrderId,
              printAnyway: true,
            }),
        },
        decline: () =>
          this.options.dispatch("meal-end-declined", {
            workingOrderId: shown.workingOrderId,
            pressNumber: shown.pressNumber,
          } satisfies MealEndDeclinedDetail),
      }),
    );
  }

  /** Mark served in Print the bill's not-served list: the listed dishes the kitchen has, as listed. */
  #markListedServed(dishes: readonly MealEndUnservedDish[]): void {
    if (this.options.serveRefused()) return;
    this.options.dispatch("serve-lines", { items: serveListed(dishes) } satisfies ServeLinesDetail);
  }

  #printChoiceOpener?: HTMLElement | null;
  /** Close's page was drawn at the last update. */
  #closePage = false;

  refocusAfterChoice(): void {
    const root = this.options.host.renderRoot as ShadowRoot;
    const closing = root.activeElement?.closest<HTMLElementTagNameMap["wt-button"]>(
      '[data-foot="reopened-close"], [data-foot="reopen"]',
    );
    const page = root.querySelector("till-close-bill-dialog") !== null;
    const left = this.#closePage && !page && root.activeElement === null;
    this.#closePage = page;
    // A greyed button loses the focus to the page once it has drawn itself.
    if (closing?.disabled || left)
      void focusIn(this.options.host, "[data-table-menu]", { preventScroll: true });
    if (root.querySelector("[data-bill-print-panel]")) {
      if (this.#printChoiceOpener === undefined)
        this.#printChoiceOpener =
          root.activeElement?.closest<HTMLElement>("[data-finish-refusal] [data-print-bill]") ??
          null;
      return;
    }
    if (this.#printChoiceOpener === undefined) return;
    this.#printChoiceOpener?.focus();
    this.#printChoiceOpener = undefined;
    if (root.activeElement === null) root.querySelector<HTMLElement>("[data-table-menu]")?.focus();
  }

  items(
    bill: PartyBill,
  ): Record<"invoice" | "receipt" | "reopen", TemplateResult | typeof nothing> {
    const { host } = this.options;
    const target = { workingOrderId: bill.workingOrderId };
    const issued = host.takesOrders && bill.receiptAvailable;
    const paid =
      isPaid(bill) && issued && bill.invoiceType === "F2" && bill.latestCustomer === undefined;
    const reopened = owing(bill) && bill.reopened === true && issued;
    return {
      invoice:
        host.fullInvoices &&
        (paid || reopened || (owing(bill) && bill.invoiceNumber === undefined)) &&
        bill.cancelled !== true &&
        host.paymentConfirmation === undefined
          ? billActionRow(
              "invoice.full",
              (event) =>
                paid
                  ? this.options.fromMenu(event, () =>
                      this.options.dispatch("paid-order-receipt", { id: bill.workingOrderId }),
                    )
                  : reopened
                    ? this.options.fromMenu(event, () =>
                        host.paidBill?.changeCustomer(bill.workingOrderId),
                      )
                    : this.options.dispatch("choose-bill-invoice", {
                        ...target,
                        revision: bill.revision,
                      }),
              {
                hook: "invoice",
                disabled:
                  host.busy || (reopened && host.paidBill?.changing(bill.workingOrderId) === true),
              },
            )
          : nothing,
      receipt:
        host.canPrintReceipt &&
        (bill.status === "settled" || bill.status === "placed") &&
        bill.receiptAvailable
          ? billActionRow(
              "table.bill_receipt",
              () => this.options.dispatch("reprint-bill", target),
              {
                hook: "receipt",
                direct: true,
              },
            )
          : nothing,
      reopen: this.#reopens(bill)
        ? billActionRow(
            "split.action",
            () => this.options.dispatch("split-after-print-bill", target),
            { hook: "reopen", disabled: host.busy, direct: reopensInPlace(bill) },
          )
        : nothing,
    };
  }
}
