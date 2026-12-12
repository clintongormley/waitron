import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { compareDecimal, decimal } from "@waitron/shared";
import type { MealEndUnservedDish, PartyBill } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import {
  billLabel,
  billName,
  emptyOpenBill,
  finishBlocker,
  overpaidOf,
  owing,
  printBillOffered,
  shownBills,
  stillOwed,
} from "../state/bill-state.js";
import { servableDishes, serveListed } from "../widgets/dish-format.js";
import { invoiceFallbackNote } from "../widgets/invoice-fallback-note.js";
import type { StringKey } from "../i18n/strings.js";
import type { AdjustTarget } from "../state/adjust-target.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import {
  billActionRow,
  billActions,
  billSwitcher,
  discountBillRow,
} from "./table-bill-controls.js";
import { tableBillPrintPanel } from "./table-bill-print-panel.js";
import type { ServeLinesDetail } from "./table-service-details.js";
import { printProblem } from "./table-print-problem.js";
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
  readonly shownBill: PartyBill | undefined;
  readonly draftStore: WorkingOrderStore | null;
  placeOrderPanels(): void;
  fromMenu(event: Event, choose: () => void): void;
  movable(): boolean;
  adjustable(): boolean;
  openBillNaming(): void;
  discount(target: AdjustTarget): void;
  serveRefused(): boolean;
  dispatch(type: string, detail: unknown): void;
}

export class TableOrderBillDocuments {
  constructor(private readonly options: BillDocumentOptions) {}

  controls(): TemplateResult | typeof nothing {
    const { host } = this.options;
    if (host.party === null) return nothing;
    const draft = this.options.draftStore;
    const hideAmount =
      this.options.pay.payQuoteOut(draft) ||
      (this.options.pay.billHasUnsent() && overpaidOf(this.options.shownBill ?? null) !== null);
    return html`<div class="head-bill-controls">
      ${billSwitcher({
        party: host.party,
        tables: host.tables,
        bills: host.bills,
        billId: host.orderId,
        personId: host.personId,
        shownOwes: hideAmount ? null : this.options.pay.payEstimate(draft),
        newBillBusy: host.newBillBusy,
        place: () => this.options.placeOrderPanels(),
        onSwitch: (workingOrderId) =>
          this.options.actionWindow.leavingActions(() =>
            this.options.dispatch("switch-bill", { workingOrderId }),
          ),
        onNewBill: () =>
          this.options.actionWindow.leavingActions(() => this.options.dispatch("new-bill", {})),
      })}
      ${this.#billActions()}
    </div>`;
  }

  #billActions(): TemplateResult | typeof nothing {
    const { host } = this.options;
    const shown = shownBills(host.bills).find((bill) => bill.workingOrderId === host.orderId);
    if (host.party === null || shown === undefined) return nothing;
    const action = (name: string, key: StringKey, choose: () => void) =>
      billActionRow(key, (event) => this.options.fromMenu(event, choose), { action: name });
    const verb = (name: ActionVerb, key: StringKey) =>
      action(name, key, () => this.options.actionWindow.chooseVerb(name));
    const { invoice, receipt, cancelCredit, reopen } = this.items(shown);
    const empty = emptyOpenBill(
      shown,
      host.lines.length,
      this.options.draftStore?.lines.length ?? 0,
    );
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
      shown.status === "open" && !empty ? verb("move-dishes", "table.action_move_dishes") : nothing,
      shown.status === "open" && this.options.actionWindow.otherBills().length > 0
        ? verb("merge", "table.action_merge_bills")
        : nothing,
      this.options.movable() ? verb("move-bill", "table.action_move_bill") : nothing,
      action("name-bill", "table.action_name_bill", () => this.options.openBillNaming()),
      this.options.adjustable() && host.lines.length > 0
        ? discountBillRow(
            billName(host.billPanelPartyName, shown),
            this.options.pay.store!.total,
            (event, target) => this.options.fromMenu(event, () => this.options.discount(target)),
          )
        : nothing,
      owing(shown) &&
      !shown.leftUnpaid &&
      compareDecimal(decimal(stillOwed(shown)), decimal("0")) > 0
        ? action("left-unpaid", "departure.record", () =>
            this.options.dispatch("record-unpaid-departure", {
              workingOrderId: shown.workingOrderId,
            }),
          )
        : nothing,
      cancelCredit,
      reopen,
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
    ];
    return billActions(
      shown,
      rows,
      () => this.options.placeOrderPanels(),
      this.options.pay.payAmount(this.options.draftStore),
    );
  }

  printProblem(): TemplateResult | typeof nothing {
    return printProblem(this.options.host.printProblems, (detail) =>
      this.options.dispatch("reprint-kitchen-tickets", detail),
    );
  }

  /** Finish table's refusal while a bill is unpaid, naming the bill {@link finishBlocker} picks. */
  finishRefusal(): TemplateResult | typeof nothing {
    const { host } = this.options;
    if (host.party === null || !host.finishRefused) return nothing;
    const firstUnpaid = finishBlocker(shownBills(host.bills), host.orderId);
    if (firstUnpaid !== undefined && overpaidOf(firstUnpaid) !== null) return nothing;
    return html`<div class="finish-refusal" role="alert" data-finish-refusal>
      <span>${codeMessage("party.bill_outstanding")}</span>
      <div class="finish-refusal-actions">
        ${
          firstUnpaid === undefined
            ? nothing
            : html`<wt-button
                  size="sm"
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
                        size="sm"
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
                    : nothing
                }
                <span>${t("departure.finish_hint")}</span>`
        }
      </div>
    </div>`;
  }

  /** The till reads the dishes and the payments awaiting an answer of the bill on screen only. */
  printOffered(bill: PartyBill): boolean {
    const { host } = this.options;
    const onScreen = bill.workingOrderId === host.orderId;
    return printBillOffered(bill, host.deviceEquipment, {
      dishes: onScreen ? host.lines.length : undefined,
      paymentUnanswered:
        onScreen && (host.paymentConfirmation !== undefined || host.billPaymentHeld),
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

  choice() {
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

  refocusAfterChoice(): void {
    const root = this.options.host.renderRoot as ShadowRoot;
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
  ): Record<"invoice" | "receipt" | "cancelCredit" | "reopen", TemplateResult | typeof nothing> {
    const { host } = this.options;
    const target = { workingOrderId: bill.workingOrderId };
    const reopens = bill.status === "placed" && bill.receiptAvailable;
    const credits = reopens && !bill.hasPayments;
    return {
      invoice:
        host.fullInvoices &&
        owing(bill) &&
        bill.invoiceNumber === undefined &&
        host.paymentConfirmation === undefined
          ? billActionRow(
              "invoice.full",
              () =>
                this.options.dispatch("choose-bill-invoice", {
                  ...target,
                  revision: bill.revision,
                }),
              { hook: "invoice", disabled: host.busy },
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
      cancelCredit: credits
        ? billActionRow(
            "cancel_credit.action",
            () => this.options.dispatch("cancel-credit-bill", target),
            { hook: "cancel-credit" },
          )
        : nothing,
      reopen:
        reopens && host.takesPayment
          ? billActionRow(
              "split.action",
              () => this.options.dispatch("split-after-print-bill", target),
              {
                hook: "reopen",
              },
            )
          : nothing,
    };
  }
}
