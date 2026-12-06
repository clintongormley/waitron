import { outsideCardFields, outsideCardValues, outsideCardStyles } from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import type { BillUnsent } from "../api/payments-api.js";
import { billUnsentText } from "../state/bill-unsent.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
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
import { CashPayHost, cashCheck, cashPayStyles, cashRows, figureRowsStyles } from "./cash-pay.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import { orderColumnWidth } from "../screens/order-column-styles.js";
import {
  DRAFT_SIDE_BY_SIDE_MIN_WIDTH,
  dockedPayPanelStyles,
} from "../screens/table-action-panel-placement.js";

/** Where a table order shows its column beside the menu and docks Pay in it. The order measures
 * its own box against the same width, so it switches a few pixels wider than this. */
const ORDER_COLUMN_BESIDE = `(min-width: ${DRAFT_SIDE_BY_SIDE_MIN_WIDTH}px) and (not (${LANDSCAPE_PHONE}))`;

/** What the collection window closed to: a receipt to make a full invoice, or the pay-later window. */
export type FindBillCloseDetail = { saleId: string } | { deferred: true };

export interface FindBillPayDetail {
  workingOrderId: string;
  tender: Tender;
  invoiced: boolean;
}

/** What is typed on the sheet; the Cash screen's own draft holds the cash. */
type CollectionDraft = {
  method: "cash" | "card";
  externalRef: string;
  outside: OutsideCardDetails;
};

@customElement("till-find-bill-dialog")
export class TillFindBillDialog extends LitElement {
  static override styles = [
    baseStyles,
    outsideCardStyles,
    cashPayStyles,
    figureRowsStyles,
    dockedPayPanelStyles,
    orderColumnWidth("wt-dialog[data-pay-docked]"),
    css`
      wt-dialog[data-pay-docked][full-screen] {
        --wt-dialog-inset-inline-start: calc(100% - var(--order-column-width));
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
      }
      /* Capped at the line less the row's 20px icon and the tile's gap, so a long label wraps
         beside the icon instead of pushing it onto a line of its own. */
      .actions wt-choice-tile::part(label) {
        inline-size: max-content;
        max-inline-size: calc(
          100cqi - var(--wt-space-4) - var(--wt-space-1) - var(--wt-space-2) - var(--wt-space-1) / 2
        );
      }
      /* Drops under the label when the two do not fit on one line, and then fills that line, so
         the hint stays on one line at the row's right end; the tile's own cap of half the row
         would wrap it and leave it short of the end. */
      .actions wt-choice-tile::part(hint) {
        flex: 1 0 auto;
        max-inline-size: none;
      }
      .methods {
        display: flex;
        gap: var(--wt-space-2);
      }
      p {
        margin: 0;
      }
      wt-top-bar::part(back-label) {
        white-space: normal;
      }
      /* The bar caps Back at a third of its width; in the pane the short title gives way instead. */
      wt-dialog[data-pay-docked] wt-top-bar::part(back) {
        max-inline-size: none;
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
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  @state() private active = true;
  #generation = 0;
  #scope?: DraftScope<CollectionDraft>;
  #leave?: LeaveCoordinator;
  #baseline?: CollectionDraft;
  /** Cash, for a bill that owes something, shows the shared Cash screen in place of the sheet. */
  readonly #cash = new CashPayHost(this);
  readonly #docked = new MediaQueryController(this, ORDER_COLUMN_BESIDE);
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy || this.unconfirmed) return false;
    if (reason === "escape" && this.#cash.shown) {
      this.#backFromCash();
      return false;
    }
    return (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#dropDrafts();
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
      this.method = tender.method;
      if (tender.method === "card") {
        this.externalRef = tender.externalRef ?? "";
        this.outside = outsideCardValues(tender);
      }
    }
    const offered = this.#methods();
    if (offered.length > 0 && !offered.includes(this.method)) this.method = offered[0]!;
    if (this.#cash.shown && !this.busy && (!offered.includes("cash") || this.method !== "cash"))
      this.#cash.close();
    this.#cash.afterSend(this.busy, this.unconfirmed);
    if (changed.has("busy") && this.busy) {
      if (this.#baseline) this.#scope?.commit(this.#baseline);
      this.#cash.sending();
    }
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
        this.externalRef = value.externalRef;
        this.outside = value.outside;
      },
    });
    this.#scope?.commit(this.#baseline);
    if (this.#cash.shown) this.#cash.open(this.#leave);
  }

  #dropDrafts(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#cash.release();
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
    return JSON.stringify({ method: "cash" });
  }

  #closed(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
    this.active = false;
    this.#dropDrafts();
    this.#emit("find-bill-close", this.#closingTo);
  }

  closeSaved(): void {
    this.#dropDrafts();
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
      this.#cash.close();
      this.method = this.#methods()[0] ?? "cash";
      this.#emit("find-bill-selection");
    };
    if (this.#scope !== undefined && this.#leave!.isDirty([this])) {
      void this.#leave!.request({ scopes: [this], reason: "navigation", proceed: accept });
    } else accept();
  }

  #owes(bill: BillLookupRow): boolean {
    return compareDecimal(decimal(bill.stillOwed), decimal("0")) > 0;
  }

  #openCash(opener: string): void {
    this.#leave ??= leaveCoordinatorFor(this);
    this.#cash.open(this.#leave, opener);
  }

  #backFromCash(): void {
    if (this.busy) return;
    this.#cash.close();
  }

  /** The cash to send, checked at the press; null when there is none to send. */
  #cashToSend(bill: BillLookupRow): string | null {
    if (this.unconfirmed)
      return this.confirmationTender?.method === "cash" ? this.confirmationTender.amount : null;
    if (!this.#owes(bill)) return bill.stillOwed;
    const { valid, short } = cashCheck(this.#cash.tendered, bill.stillOwed);
    return valid && !short ? typedAmount(this.#cash.tendered) : null;
  }

  #collect(): void {
    const bill = this.selected;
    if (!this.isConnected || !this.active || bill === null || this.busy) return;
    if (!this.#methods().includes(this.method)) return;
    if (this.method === "cash" && !this.unconfirmed && this.#owes(bill) && !this.#cash.shown) {
      this.#openCash("[data-collect]");
      return;
    }
    const cash = this.method === "cash" ? this.#cashToSend(bill) : null;
    if (this.method === "cash" && cash === null) return;
    this.#emit("find-bill-pay", {
      workingOrderId: bill.workingOrderId,
      tender:
        cash !== null
          ? { method: "cash", amount: cash }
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

  #cashScreen(bill: BillLookupRow) {
    const { valid, short, change } = cashCheck(this.#cash.tendered, bill.stillOwed);
    return this.#cash.render({
      billName: bill.label ?? String(bill.invoiceNumber ?? bill.orderNumber),
      due: bill.stillOwed,
      change,
      error: short ? t("bill_pay.tendered_short") : "",
      refusal: this.#errorText(bill),
      notices: [],
      recovery: nothing,
      busy: this.busy,
      ready: valid && !short && this.#methods().includes("cash"),
      backLabel: t("find_bill.title"),
      back: () => this.#backFromCash(),
      proceed: () => this.#collect(),
    });
  }

  override render() {
    const bill = this.selected;
    if (bill === null) return nothing;
    const amount = formatMoney(bill.stillOwed, currentLocale());
    const methods = this.#methods();
    const saleId = bill.receiptSaleId;
    const deferred = bill.deferred !== undefined && !this.unconfirmed;
    const cash = this.#cash.shown ? this.#cashScreen(bill) : null;
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .fullScreen=${cash !== null}
      ?data-pay-docked=${cash !== null && this.#docked.matches}
      .ariaLabel=${cash === null ? "" : t("find_bill.title")}
      .heading=${cash === null ? t("find_bill.title") : ""}
      .dismissible=${!this.busy && !this.unconfirmed}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      @wt-close=${this.#closed}
    >
      ${cash ?? this.#sheet(bill, amount, methods, saleId, deferred)}
    </wt-dialog>`;
  }

  #sheet(
    bill: BillLookupRow,
    amount: string,
    methods: readonly ("cash" | "card")[],
    saleId: string | undefined,
    deferred: boolean,
  ) {
    return html`<div class="body">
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
                      size="row"
                      check-position="none"
                      .label=${t("invoice.full_instead")}
                      .hint=${t("full_invoice.make_hint")}
                      .disabled=${this.busy || this.unconfirmed}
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
                      .label=${t("deferred_close.title")}
                      .hint=${t("deferred_close.title_hint")}
                      .disabled=${this.busy}
                      @click=${() => this.#back({ deferred: true })}
                      ><wt-icon slot="leading" name="menu-unpaid"></wt-icon
                    ></wt-choice-tile>`
              }
            </div>`
      }
      ${methods.length === 0 ? nothing : this.#methodFields(methods, bill)}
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
                .disabled=${this.busy}
                @click=${() => this.#collect()}
              >
                ${t("find_bill.confirm").replace("{amount}", amount)}</wt-button
              >`
        }
      </wt-form-actions>
    </div>`;
  }

  #methodFields(methods: readonly ("cash" | "card")[], bill: BillLookupRow) {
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
                  if (this.#owes(bill)) this.#openCash("[data-cash]");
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
          ? this.#sentCash(bill)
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

  /** After a lost answer: the cash that was sent, and its change, to send again as it was. */
  #sentCash(bill: BillLookupRow) {
    const tender = this.unconfirmed ? this.confirmationTender : undefined;
    if (tender?.method !== "cash") return nothing;
    const { change } = cashCheck(tender.amount, bill.stillOwed);
    return change === null
      ? nothing
      : html`<dl class="figure-rows">${cashRows(tender.amount, change)}</dl>`;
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
        : "";
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-find-bill-dialog": TillFindBillDialog;
  }
}
