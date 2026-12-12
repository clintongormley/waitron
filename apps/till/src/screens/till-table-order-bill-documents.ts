import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { MealEndUnservedDish, PartyBill } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { billLabel, owing, printBillOffered } from "../state/bill-state.js";
import { servableDishes, serveListed } from "../widgets/dish-format.js";
import { invoiceFallbackNote } from "../widgets/invoice-fallback-note.js";
import { billActionRow } from "./table-bill-controls.js";
import { tableBillPrintPanel } from "./table-bill-print-panel.js";
import type { ServeLinesDetail } from "./table-service-details.js";
import type { MealEndDeclinedDetail, TillTableOrderScreen } from "./till-table-order-screen.js";

interface BillDocumentOptions {
  readonly host: TillTableOrderScreen;
  serveRefused(): boolean;
  dispatch(type: string, detail: unknown): void;
}

export class TableOrderBillDocuments {
  constructor(private readonly options: BillDocumentOptions) {}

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
