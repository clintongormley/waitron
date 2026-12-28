import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import type { TillApi } from "../api/client.js";
import { moneyPlus } from "../state/bill-payment.js";
import { billNumberLabel } from "../state/bill-state.js";
import {
  approvalStep,
  approvalStepStyles,
  leaveApproval,
  type ApprovalAsked,
} from "./approval-step.js";
import { approverRefusal, type OverrideConfirmDetail } from "./supervisor-override-dialog.js";
import { paymentRowStyles } from "./bill-pay-dialog-styles.js";
import { restoredPayments } from "./bill-payments-list.js";
import { billUnsentText } from "../state/bill-unsent.js";
import type { FoundBillError } from "../state/found-bill-pay.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { baseStyles, focusFirstInvalid, formMessageStyles, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-icon.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { Tender } from "../api/payments-api.js";
import { clockUnusableText, currentLocale, overLimitText, t } from "../i18n/t.js";
import { tablesTitle } from "../state/floor-today.js";
import { codeMessage } from "../i18n/codes.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import { trackDialog } from "./track-dialog.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { MediaQueryController } from "@waitron/ui";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import {
  payNotice,
  payNoticeStyles,
  paymentSlipButton,
  paymentSlipStyles,
  type PaymentSlipAction,
} from "./pay-equipment.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

/** What the collection window closed to: a receipt to make a full invoice, the pay-later window, or
 * the Cancel bill screen. */
export type FindBillCloseDetail = { saleId: string } | { deferred: true } | { cancels: true };

/** `find-bill-reopen`'s detail: the table, or the counter, Reopen bill was asked to take the bill
 * to; null when the places were asked for. */
export type FindBillReopenPick = { table: TableState } | { counter: true };

export interface FindBillReopenView {
  tables: readonly TableState[];
  zones: readonly FloorZone[];
  refusal: string | null;
  /** The till's counter, listed first; absent on a till without one. */
  counter?: { closed: boolean };
}

const NO_REOPEN: FindBillReopenView = { tables: [], zones: [], refusal: null };

export interface FindBillPayDetail {
  workingOrderId: string;
  tender: Tender;
  invoiced: boolean;
}

@customElement("till-find-bill-dialog")
export class TillFindBillDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    paymentRowStyles,
    approvalStepStyles,
    tablePickerStyles,
    paymentSlipStyles,
    payNoticeStyles,
    formMessageStyles,
    css`
      wt-step-sheet::part(heading) {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
        letter-spacing: normal;
        text-transform: none;
      }
      wt-step-sheet:has(> till-supervisor-override-dialog)::part(rows) {
        padding-inline: 0;
      }
      .fields {
        padding-inline: var(--wt-space-1);
        display: grid;
        gap: var(--wt-space-4);
      }
      .fact {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      [data-record-outcome] {
        margin-inline-start: auto;
      }
      .payment-text {
        flex: 1 0 max-content;
      }
      .payment-text .muted {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        width: min(
          var(--wt-form-max-width),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
      }
      /* Pay beside the results stands in the window's place. */
      wt-dialog[data-behind-pay] {
        --wt-dialog-scrim: transparent;
      }
      wt-dialog[data-behind-pay]::part(dialog) {
        opacity: 0;
      }
      .body > .form-message {
        margin: 0 0 calc(-1 * var(--wt-space-1));
      }
      .summary {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
      }
      .actions {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }
      p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) bill: BillLookupRow | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) invoiceLookup?: AbortSignal;
  @property({ type: Boolean }) paymentSending = false;
  @property({ type: Boolean }) unconfirmed = false;
  @property({ type: Boolean }) tenderUnanswered = false;
  @property({ type: Boolean }) cardUnanswered = false;
  /** Pay is open for the bill in the order column's place. */
  @property({ type: Boolean }) behindPay = false;
  @property({ type: Boolean }) takesCash = false;
  @property({ type: Boolean }) takesManualCard = false;
  @property({ type: Boolean }) takesReaderCard = false;
  @property({ attribute: false }) error?: FoundBillError;
  /** A reader payment on the bill for less than it owed, whose slip Waitron prints. */
  @property({ attribute: false }) paymentSlip?: PaymentSlipAction;
  /** The floor Reopen bill lists, and why the app's reopen was refused: the window then shows its
   * body with that refusal. */
  @property({ attribute: false }) reopen: FindBillReopenView = NO_REOPEN;
  /** Reopen bill's places are shown in place of the body. */
  @state() private choosingPlace = false;
  @state() private shownReopenRefusal: string | null = null;
  @property({ attribute: false }) api!: TillApi;
  @state() private card?: number;
  @state() private outcome?: "received" | "failed";
  @state() private note = "";
  @state() private approval?: ApprovalAsked;
  @state() private attempted = false;
  @state() private staffError?: FailedReadView;
  @state() private sending = false;
  @state() private refusedPay = false;
  @state() private selected: BillLookupRow | null = null;
  @state() private active = true;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("reopen") && this.reopen.refusal !== changed.get("reopen")?.refusal) {
      this.shownReopenRefusal = this.reopen.refusal;
      if (this.reopen.refusal !== null) this.choosingPlace = false;
    }
    if (changed.has("bill") && this.bill !== null && this.bill !== this.selected)
      this.#select(this.bill);
  }

  /** A bill that owes nothing is taken at once: as cash where the device takes it, else as a hand-keyed card. */
  #zeroTender(bill: BillLookupRow): Tender | null {
    if (this.takesCash) return { method: "cash", amount: bill.stillOwed };
    if (this.takesManualCard) return { method: "card", amount: bill.stillOwed };
    return null;
  }

  #payable(bill: BillLookupRow): boolean {
    if (this.unconfirmed || this.cardUnanswered) return true;
    return this.#owes(bill)
      ? this.takesCash || this.takesManualCard || this.takesReaderCard
      : this.#zeroTender(bill) !== null;
  }

  #closed(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
    this.active = false;
    this.#emit("find-bill-close", this.#closingTo);
    if (this.#closingTo && "cancels" in this.#closingTo)
      this.#emit("close-without-paying", {
        workingOrderId: this.selected!.workingOrderId,
        found: { label: this.#reference(this.selected!), ...this.selected!.cancels },
      });
  }

  closeSaved(): void {
    this.active = false;
    this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.closeAfter("saved");
  }

  /** Set by Full invoice instead, Defer payment or Cancel bill: what the close asks the till to open. */
  #closingTo: FindBillCloseDetail | undefined;
  /** A close asked and not yet answered keeps its destination: the dialog refuses a second ask. */
  #closeAsked = false;

  #back(closingTo?: FindBillCloseDetail): void {
    if (!this.isConnected || !this.active || this.busy || this.unconfirmed || this.#closeAsked)
      return;
    this.#closeAsked = true;
    this.#closingTo = closingTo;
    void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!
      .requestClose("navigation")
      .then((closed) => {
        this.#closeAsked = false;
        if (!closed) this.#closingTo = undefined;
      });
  }

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #select(row: BillLookupRow): void {
    if (
      !this.isConnected ||
      !this.active ||
      this.busy ||
      (this.unconfirmed && this.selected !== null)
    )
      return;
    this.card = undefined;
    this.refusedPay = false;
    this.selected = row;
  }

  #owes(bill: BillLookupRow): boolean {
    return compareDecimal(decimal(bill.stillOwed), decimal("0")) > 0;
  }

  #pay(): void {
    const bill = this.selected;
    if (!this.isConnected || !this.active || bill === null || this.busy) return;
    this.shownReopenRefusal = null;
    if (bill.restoredCards) {
      this.refusedPay = true;
      return;
    }
    if (this.#owes(bill) || this.cardUnanswered) {
      this.#emit("find-bill-open-pay", {
        workingOrderId: bill.workingOrderId,
        ...(this.cardUnanswered ? { check: true } : {}),
      });
      return;
    }
    // An unanswered payment is resent as it was first sent, whatever this tender says.
    const tender =
      this.#zeroTender(bill) ??
      (this.unconfirmed ? { method: "cash" as const, amount: bill.stillOwed } : null);
    if (tender === null) return;
    this.#emit("find-bill-pay", {
      workingOrderId: bill.workingOrderId,
      tender,
      invoiced: bill.invoiceNumber !== null,
    } satisfies FindBillPayDetail);
  }

  #reference(bill: BillLookupRow) {
    return (
      bill.invoiceNumber ??
      (bill.billNumber === undefined
        ? String(bill.orderNumber ?? "")
        : billNumberLabel({ billNumber: bill.billNumber }))
    );
  }

  #record(bill: BillLookupRow, index: number) {
    const { payment, number } = bill.restoredCards![index]!;
    const amount = formatMoney(moneyPlus(payment.applied, payment.tip), currentLocale());
    const ref = this.#reference(bill);
    const card = t("bill_pay.payment")
      .replace("{n}", String(number))
      .replace("{method}", t("tender.card"));
    const options = [
      { value: "received", label: t("bill_pay.confirm_received_option") },
      { value: "failed", label: t("bill_pay.confirm_failed_payment_option") },
    ];
    const cancel = () => {
      if (!this.sending) this.card = undefined;
    };
    const incomplete = !this.outcome || !this.note.trim();
    const next = async () => {
      this.attempted = true;
      if (this.sending) return;
      if (incomplete) {
        await this.updateComplete;
        await focusFirstInvalid(this.shadowRoot!);
        return;
      }
      this.sending = true;
      try {
        this.approval = { authorizers: await this.api.listStaff({ everyone: true }), error: null };
        this.staffError = undefined;
      } catch (error) {
        this.staffError = failedTillRead(error, "login.load_failed");
      } finally {
        this.sending = false;
      }
    };
    const send = async ({ detail: override }: CustomEvent<OverrideConfirmDetail>) => {
      if (!this.approval || !this.outcome || !this.note || this.sending) return;
      this.sending = true;
      try {
        const answer = await this.api.attestRestoredCard(bill.workingOrderId, payment.id, {
          outcome: this.outcome,
          note: this.note.trim(),
          override,
        });
        if (this.isConnected && this.selected === bill)
          this.#emit("card-recorded", { answer, amount, payment, ref });
      } catch (error) {
        const refusal = approverRefusal(error, override.personId);
        if (APPROVER_REFUSALS.has(refusal.code))
          this.approval = { ...this.approval, error: refusal };
        else if (this.isConnected && this.selected === bill)
          this.#emit("card-recorded", { refusal: refusal.code });
      } finally {
        this.sending = false;
      }
    };
    return html`<wt-step-sheet
      open
      modal
      focus-sheet
      heading=${t("bill_pay.record")}
      ?busy=${this.sending}
      @wt-step-sheet-dismiss=${(e: CustomEvent) => leaveApproval(this.renderRoot, e.detail.reason, cancel)}
      @override-cancel=${() => {
        if (!this.sending) this.approval = undefined;
      }}
      @override-confirm=${send}
    >
      ${
        this.approval
          ? approvalStep({
              approval: this.approval,
              busy: this.sending,
              what: [ref, card, amount, options.find((o) => o.value === this.outcome)!.label].join(
                " · ",
              ),
            })
          : html` <section class="fields">
                <p class="fact">${ref} · ${card} · <strong>${amount}</strong></p>
                <wt-combobox
                  preserve-order
                  name="outcome"
                  .invalid=${this.attempted && !this.outcome}
                  required
                  search="never"
                  label=${t("bill_pay.confirm_outcome")}
                  placeholder=${t("bill_pay.confirm_choose_outcome")}
                  .options=${options}
                  .value=${this.outcome ?? ""}
                  @wt-change=${(e: CustomEvent) => (this.outcome = e.detail.value)}
                ></wt-combobox>
                <wt-input
                  required
                  name="note"
                  .value=${this.note}
                  .invalid=${this.attempted && !this.note.trim()}
                  label=${t("bill_pay.confirm_note")}
                  @wt-change=${(e: CustomEvent) => (this.note = e.detail.value)}
                ></wt-input>
                ${this.staffError ? firstReadNotice(this.staffError, next, true, this.sending) : nothing}
              </section>
              <wt-form-actions slot="footer">
                <wt-button slot="cancel" variant="secondary" @click=${cancel}
                  >${t("card.cancel")}</wt-button
                >
                ${
                  this.staffError
                    ? nothing
                    : html`<wt-button
                        variant="primary"
                        data-outcome-next
                        .loading=${this.sending}
                        .disabled=${this.attempted && incomplete}
                        @click=${next}
                        >${t("bill_pay.continue")}</wt-button
                      >`
                }
              </wt-form-actions>`
      }
    </wt-step-sheet>`;
  }

  override render() {
    const bill = this.selected;
    if (bill === null) return nothing;
    if (this.card !== undefined) return this.#record(bill, this.card);
    const amount = formatMoney(bill.stillOwed, currentLocale());
    const saleId = bill.receiptSaleId;
    const deferred = bill.deferred !== undefined && (!this.unconfirmed || this.cardUnanswered);
    return html`<wt-dialog
      ${trackDialog()}
      ?data-behind-pay=${this.behindPay}
      .open=${this.active}
      .heading=${this.choosingPlace ? t("find_bill.reopen_at") : bill.label || this.#reference(bill) || t("floor.unsent_bill_unnumbered")}
      .dismissible=${!this.busy && !this.unconfirmed}
      @wt-close=${this.#closed}
    >
      ${this.choosingPlace ? this.#places() : this.#sheet(bill, amount, saleId, deferred)}
    </wt-dialog>`;
  }

  #pickReopen(detail: FindBillReopenPick): void {
    if (this.isConnected && this.active && !this.busy) this.#emit("find-bill-reopen", detail);
  }

  #openPlaces(): void {
    if (
      !this.isConnected ||
      !this.active ||
      this.busy ||
      this.paymentSending ||
      this.unconfirmed ||
      this.cardUnanswered
    )
      return;
    this.choosingPlace = true;
    this.shownReopenRefusal = null;
    this.#emit("find-bill-reopen", null);
  }

  #places() {
    const { counter } = this.reopen;
    return html`<div class="body">
      ${tablePicker(
        pickableTables(this.reopen.tables, this.reopen.zones),
        (table) => this.#pickReopen({ table }),
        {
          empty: t("find_bill.reopen_no_tables"),
          zones: this.reopen.zones,
          counter:
            counter === undefined
              ? undefined
              : { closed: counter.closed, pick: () => this.#pickReopen({ counter: true }) },
        },
      )}
      <wt-form-actions ?stacked=${this.#phone.matches}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-reopen-back
          @click=${() => (this.choosingPlace = false)}
          >${t("action.back")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }

  #sheet(bill: BillLookupRow, amount: string, saleId: string | undefined, deferred: boolean) {
    const reopen = bill.reopenElsewhere !== undefined && (!this.unconfirmed || this.cardUnanswered);
    const cancels = bill.cancels !== undefined && !this.unconfirmed && !this.cardUnanswered;
    const tables = tablesTitle(bill.tables);
    const place = [tables === bill.label ? null : tables, bill.partyName].filter(Boolean).join(" ");
    const actions = saleId !== undefined || deferred || reopen || cancels;
    return html`<div class="body">
      <div class="summary">
        ${bill.label && this.#reference(bill) ? html`<span>${this.#reference(bill)}</span>` : nothing}
        ${place ? html`<span>${place}</span>` : nothing}
        <strong>${t("find_bill.owes").replace("{amount}", amount)}</strong>
      </div>
      ${paymentSlipButton(this.paymentSlip)}
      ${
        bill.restoredCards
          ? restoredPayments(bill.restoredCards, this.busy, (index) => {
              this.staffError = undefined;
              this.attempted = false;
              this.card = index;
              this.approval = undefined;
              this.outcome = undefined;
              this.note = "";
            })
          : nothing
      }
      ${
        !actions
          ? nothing
          : html`<div class="actions">
              ${
                saleId === undefined
                  ? nothing
                  : html`<wt-choice-tile
                      data-full-invoice-instead
                      size="row"
                      check-position="none"
                      chevron
                      .label=${t("invoice.full_instead")}
                      .disabled=${this.busy || this.unconfirmed || this.tenderUnanswered}
                      @click=${() => this.#back({ saleId })}
                      ><wt-icon slot="leading" name="page"></wt-icon
                    ></wt-choice-tile>`
              }
              ${
                !deferred
                  ? nothing
                  : html`<wt-choice-tile
                      data-close-deferred
                      size="row"
                      check-position="none"
                      chevron
                      .label=${t("deferred_close.title")}
                      .disabled=${this.busy || this.paymentSending || this.cardUnanswered}
                      @click=${() => {
                        if (!this.paymentSending && !this.cardUnanswered)
                          this.#back({ deferred: true });
                      }}
                      ><wt-icon slot="leading" name="card-clock"></wt-icon
                    ></wt-choice-tile>`
              }
              ${
                !reopen
                  ? nothing
                  : html`<wt-choice-tile
                      data-reopen-bill
                      size="row"
                      check-position="none"
                      chevron
                      .label=${t("split.action")}
                      .disabled=${this.busy || this.paymentSending || this.unconfirmed || this.cardUnanswered}
                      @click=${() => this.#openPlaces()}
                      ><wt-icon slot="leading" name="menu-map"></wt-icon
                    ></wt-choice-tile>`
              }
              ${
                !cancels
                  ? nothing
                  : html`<wt-choice-tile
                      data-cancel-bill
                      size="row"
                      check-position="none"
                      chevron
                      .label=${t("close_without_paying.cancel_bill")}
                      .disabled=${this.busy || this.paymentSending}
                      @click=${() => this.#back({ cancels: true })}
                      ><wt-icon slot="leading" name="menu-logout"></wt-icon
                    ></wt-choice-tile>`
              }
            </div>`
      }
      ${typeof this.error === "object" && "cardNotice" in this.error && this.error.received ? payNotice({ message: this.error.cardNotice, tone: "info" }) : nothing}
      <wt-form-actions
        ?stacked=${this.#phone.matches}
        .error=${
          this.shownReopenRefusal !== null
            ? codeMessage(this.shownReopenRefusal)
            : !this.#payable(bill) && !deferred
              ? codeMessage("device.forbidden_action")
              : this.#errorText(bill)
        }
      >
        <wt-button
          slot="cancel"
          variant="secondary"
          .disabled=${this.busy || this.unconfirmed}
          @click=${() => this.#back()}
        >
          ${t("floor.bills")}</wt-button
        >
        ${
          this.#payable(bill)
            ? html`<wt-button
                data-pay
                variant="primary"
                .loading=${this.busy || !!this.invoiceLookup}
                .disabled=${this.busy}
                @click=${() => this.#pay()}
                ${ignoreEarlyPress()}
              >
                ${this.cardUnanswered && !bill.restoredCards ? t("bill_pay.recheck") : t("bill_pay.amount_pay").replace("{amount}", amount)}</wt-button
              >`
            : nothing
        }
      </wt-form-actions>
    </div>`;
  }

  #errorText(bill: BillLookupRow): string {
    if (this.refusedPay) return t("copied_bill.refused_payment_in_flight");
    if (this.error && typeof this.error !== "string" && "cardNotice" in this.error)
      return this.error.received ? "" : this.error.cardNotice;
    return typeof this.error === "string"
      ? t(this.error)
      : this.error
        ? "code" in this.error
          ? codeMessage(this.error.code)
          : "unsentBill" in this.error
            ? billUnsentText(bill.label ?? String(bill.orderNumber), this.error.manualCard)
            : "clockUnusable" in this.error
              ? clockUnusableText(
                  this.error.clockUnusable.clockAt,
                  this.error.clockUnusable.offsetMinutes,
                )
              : overLimitText(this.error.overLimit)
        : this.cardUnanswered
          ? t("deferred_close.payment_unconfirmed")
          : "";
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-find-bill-dialog": TillFindBillDialog;
  }
}
