import { outsideCardFields, outsideCardValues, outsideCardStyles } from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import type { BillUnsent } from "../api/payments-api.js";
import { billUnsentText } from "../state/bill-unsent.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { amountEntry } from "./till-amount-entry.js";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney, stringToCents } from "@waitron/shared";
import {
  baseStyles,
  leaveCoordinatorFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-icon.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { Tender } from "../api/payments-api.js";
import { typedAmount } from "../state/bill-payment.js";
import { clockUnusableText, currentLocale, overLimitText, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import { trackDialog } from "./track-dialog.js";

/** What the collection window closed to: a receipt to make a full invoice, or the pay-later window. */
export type FindBillCloseDetail = { saleId: string } | { deferred: true };

export interface FindBillPayDetail {
  workingOrderId: string;
  tender: Tender;
  invoiced: boolean;
}

type CollectionDraft = {
  method: "cash" | "card";
  cash: string;
  externalRef: string;
  outside: OutsideCardDetails;
};

@customElement("till-find-bill-dialog")
export class TillFindBillDialog extends LitElement {
  static override styles = [
    baseStyles,
    outsideCardStyles,
    css`
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        width: min(
          var(--wt-form-max-width),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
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
      /* Top-aligned, so the icon stays level with the label's first line when the label wraps. */
      .actions wt-choice-tile::part(button) {
        container-type: inline-size;
        flex-wrap: wrap;
        align-content: center;
        align-items: flex-start;
        row-gap: 0;
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
        font-size: var(--wt-font-size-md);
      }
      /* Capped at the line less the lg icon and the tile's gap, so a long label wraps beside the
         icon instead of pushing it onto a line of its own. */
      .actions wt-choice-tile::part(label) {
        inline-size: max-content;
        max-inline-size: calc(
          100cqi - var(--wt-font-size-lg) - var(--wt-space-2) - var(--wt-space-1) / 2
        );
      }
      .actions wt-choice-tile::part(hint) {
        flex: 1 0 auto;
      }
      .actions wt-icon {
        color: var(--wt-color-primary);
      }
      .methods {
        display: flex;
        gap: var(--wt-space-2);
      }
      p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) bill: BillLookupRow | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) unconfirmed = false;
  @property({ type: Boolean }) takesCash = false;
  @property({ type: Boolean }) takesManualCard = false;
  @property({ type: Boolean }) sumUpConnected = false;

  @property({ attribute: false }) confirmationTender?: Tender;
  @property({ attribute: false }) error?:
    | StringKey
    | { overLimit: string }
    | { code: string }
    | { unsentBill: BillUnsent }
    | { clockUnusable: { clockAt: string; offsetMinutes: number } };
  @state() private selected: BillLookupRow | null = null;
  @state() private method: "cash" | "card" = "cash";
  @state() private cash = "";
  @state() private cashError = false;
  /** Until the first key, the keypad replaces the debt it was opened with, and a stray Enter
   * collects nothing. */
  private cashTyped = false;
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  @state() private active = true;
  #generation = 0;
  #scope?: DraftScope<CollectionDraft>;
  #leave?: LeaveCoordinator;
  #baseline?: CollectionDraft;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    !this.unconfirmed &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#generation++;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("bill") && this.bill !== null && this.bill !== this.selected)
      this.#select(this.bill);
    if (
      this.unconfirmed &&
      this.confirmationTender !== undefined &&
      (changed.has("confirmationTender") || changed.has("unconfirmed"))
    ) {
      const tender = this.confirmationTender;
      if (tender.method === "cash") {
        this.method = "cash";
        this.cash = tender.amount;
      } else if (tender.method === "card") {
        this.method = "card";
        this.externalRef = tender.externalRef ?? "";
        this.outside = outsideCardValues(tender);
      }
      this.cashError = false;
      this.cashTyped = false;
    }
    const offered = this.#methods();
    if (offered.length > 0 && !offered.includes(this.method)) this.method = offered[0]!;
    if (changed.has("busy") && this.busy && this.#baseline) this.#scope?.commit(this.#baseline);
    if (!this.isConnected || !this.active || this.selected === null || this.#scope) return;
    this.#baseline ??= this.#draft();
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<CollectionDraft>({
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => this.#comparable(a) === this.#comparable(b),
      restore: (value) => {
        this.method = value.method;
        this.cash = value.cash;
        this.externalRef = value.externalRef;
        this.outside = value.outside;
        this.cashError = false;
        this.cashTyped = false;
      },
    });
    this.#scope?.commit(this.#baseline);
  }

  /** A payment awaiting its answer keeps its own method, so its retry can be sent as it was. */
  #methods(): ("cash" | "card")[] {
    const kept = this.unconfirmed ? this.confirmationTender?.method : undefined;
    return [
      ...(this.takesCash || kept === "cash" ? (["cash"] as const) : []),
      ...(this.takesManualCard || kept === "card" ? (["card"] as const) : []),
    ];
  }

  #draft(): CollectionDraft {
    return {
      method: this.method,
      cash: this.cash,
      externalRef: this.externalRef,
      outside: this.outside,
    };
  }

  #comparable(value: CollectionDraft): string {
    if (value.method === "card")
      return JSON.stringify({
        method: "card",
        externalRef: value.externalRef.trim(),
        ...outsideCardValues(value.outside, this.sumUpConnected),
      });
    let amount: string | { invalid: string };
    try {
      amount = stringToCents(value.cash).toString();
    } catch {
      amount = { invalid: value.cash };
    }
    return JSON.stringify({ method: "cash", amount });
  }

  #closed(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#emit("find-bill-close", this.#closingTo);
  }

  closeSaved(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.active = false;
    this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.closeAfter("saved");
  }

  /** Set by Full invoice instead or Close as deferred payment: what the close asks the till to open. */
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
    const generation = ++this.#generation;
    const accept = () => {
      if (
        !this.isConnected ||
        !this.active ||
        this.busy ||
        this.bill !== row ||
        generation !== this.#generation
      )
        return;
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#baseline = undefined;
      this.selected = row;
      this.cash = row.stillOwed;
      this.cashError = false;
      this.cashTyped = false;
      this.method = this.#methods()[0] ?? "cash";
      this.#emit("find-bill-selection");
    };
    if (this.#scope?.isDirty()) {
      void this.#leave!.request({ scopes: [this], reason: "navigation", proceed: accept });
    } else accept();
  }

  #collect(): void {
    const bill = this.selected;
    if (!this.isConnected || !this.active || bill === null || this.busy) return;
    if (!this.#methods().includes(this.method)) return;
    if (this.method === "cash") {
      const enough = this.#cashEnough();
      this.cashError = !enough;
      if (!enough) return;
    }
    this.#emit("find-bill-pay", {
      workingOrderId: bill.workingOrderId,
      tender:
        this.method === "cash"
          ? { method: "cash", amount: typedAmount(this.cash)! }
          : {
              method: "card",
              amount: bill.stillOwed,
              ...(this.externalRef.trim() ? { externalRef: this.externalRef.trim() } : {}),
              ...outsideCardValues(
                this.outside,
                this.unconfirmed ? undefined : this.sumUpConnected,
              ),
            },
      invoiced: bill.invoiceNumber !== null,
    } satisfies FindBillPayDetail);
  }

  override render() {
    const bill = this.selected;
    if (bill === null) return nothing;
    const amount = formatMoney(bill.stillOwed, currentLocale());
    const methods = this.#methods();
    const saleId = bill.receiptSaleId;
    const deferred = bill.deferred !== undefined && !this.unconfirmed;
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .heading=${t("find_bill.title")}
      .dismissible=${!this.busy && !this.unconfirmed}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      @wt-close=${this.#closed}
    >
      <div class="body">
        <div class="summary">
          <span>${bill.invoiceNumber ?? bill.orderNumber} ${bill.label ?? ""}</span
          ><span>${bill.tables.join(", ")} ${bill.partyName ?? ""}</span
          ><strong>${t("find_bill.owes").replace("{amount}", amount)}</strong>
        </div>
        ${
          saleId === undefined && !deferred
            ? nothing
            : html`<div class="actions">
                ${
                  saleId === undefined
                    ? nothing
                    : html`<wt-choice-tile
                        data-full-invoice-instead
                        check-position="none"
                        .label=${t("invoice.full_instead")}
                        .hint=${t("full_invoice.make_hint")}
                        .disabled=${this.busy || this.unconfirmed}
                        @click=${() => this.#back({ saleId })}
                        ><wt-icon slot="leading" size="lg" name="menu-bill"></wt-icon
                      ></wt-choice-tile>`
                }
                ${
                  !deferred
                    ? nothing
                    : html`<wt-choice-tile
                        data-close-deferred
                        check-position="none"
                        .label=${t("deferred_close.title")}
                        .hint=${t("deferred_close.title_hint")}
                        .disabled=${this.busy}
                        @click=${() => this.#back({ deferred: true })}
                        ><wt-icon slot="leading" size="lg" name="menu-unpaid"></wt-icon
                      ></wt-choice-tile>`
                }
              </div>`
        }
        ${methods.length === 0 ? nothing : this.#methodFields(methods, amount)}
        <wt-form-actions
          .error=${methods.length === 0 && !deferred ? codeMessage("device.forbidden_action") : this.#errorText(bill)}
        >
          <wt-button
            slot="cancel"
            variant="secondary"
            .disabled=${this.busy || this.unconfirmed}
            @click=${() => this.#back()}
          >
            ${t("find_bill.back")}</wt-button
          >
          ${
            methods.length === 0
              ? nothing
              : html`<wt-button
                  data-collect
                  variant="primary"
                  .loading=${this.busy}
                  .disabled=${this.busy || (this.method === "cash" && this.#cashShown())}
                  @click=${() => this.#collect()}
                >
                  ${t("find_bill.confirm").replace("{amount}", amount)}</wt-button
                >`
          }
        </wt-form-actions>
      </div>
    </wt-dialog>`;
  }

  #methodFields(methods: readonly ("cash" | "card")[], amount: string) {
    return html`<div class="methods">
        ${
          methods.includes("cash")
            ? html`<wt-button
                data-cash
                variant=${this.method === "cash" ? "primary" : "secondary"}
                .disabled=${this.busy || this.unconfirmed}
                @click=${() => {
                  if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
                  this.method = "cash";
                  this.#scope?.changed();
                }}
                >${t("find_bill.cash")}</wt-button
              >`
            : nothing
        }
        ${
          methods.includes("card")
            ? html`<wt-button
                data-card
                variant=${this.method === "card" ? "primary" : "secondary"}
                .disabled=${this.busy || this.unconfirmed}
                @click=${() => {
                  if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
                  this.method = "card";
                  this.#scope?.changed();
                }}
                >${t("find_bill.card")}</wt-button
              >`
            : nothing
        }
      </div>
      ${
        this.method === "cash"
          ? this.#cashEntry(amount)
          : html`<wt-input
                name="terminal-reference"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                .label=${t("find_bill.card_reference")}
                .value=${live(this.externalRef)}
                .disabled=${this.busy || this.unconfirmed}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  event.stopPropagation();
                  if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
                  this.externalRef = event.detail.value;
                  this.#scope?.changed();
                }}
              ></wt-input
              >${outsideCardFields(
                this.outside,
                (value) => {
                  this.outside = value;
                  this.#scope?.changed();
                },
                this.sumUpConnected,
                this.busy || this.unconfirmed,
              )}`
      } `;
  }

  #cashEntry(amount: string) {
    const entry = amountEntry({
      name: "cash-received",
      label: t("find_bill.cash_received"),
      value: this.cash,
      padValue: this.cashTyped ? this.cash : "",
      disabled: this.busy || this.unconfirmed,
      error: this.#cashShown() ? t("find_bill.cash_short").replace("{amount}", amount) : "",
      change: (event) => {
        event.stopPropagation();
        if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
        this.cash = event.detail.value;
        this.cashTyped = true;
        this.cashError = false;
        this.#scope?.changed();
      },
      enter: () => {
        if (this.cashTyped) pressIfEnabled(this.shadowRoot!.querySelector("[data-collect]"));
      },
    });
    return html`${entry.field}${entry.pad}`;
  }

  #cashEnough(): boolean {
    const bill = this.selected;
    if (bill === null) return false;
    try {
      const amount = typedAmount(this.cash);
      return amount !== null && stringToCents(amount) >= stringToCents(bill.stillOwed);
    } catch {
      return false;
    }
  }

  /** A typed amount's own error shows once something is typed; an empty one only after Collect. */
  #cashShown(): boolean {
    return this.cashError || (this.cash.trim() !== "" && !this.#cashEnough());
  }

  #errorText(bill: BillLookupRow): string {
    return typeof this.error === "string"
      ? t(this.error)
      : this.error
        ? "code" in this.error
          ? codeMessage(this.error.code)
          : "unsentBill" in this.error
            ? billUnsentText(bill.label ?? String(bill.orderNumber))
            : "clockUnusable" in this.error
              ? clockUnusableText(
                  this.error.clockUnusable.clockAt,
                  this.error.clockUnusable.offsetMinutes,
                )
              : overLimitText(this.error.overLimit)
        : this.method === "cash" && this.#cashShown()
          ? t("form.fix_fields")
          : "";
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-find-bill-dialog": TillFindBillDialog;
  }
}
