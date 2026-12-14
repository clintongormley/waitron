import { outsideCardFields, outsideCardValues, outsideCardStyles } from "./outside-card.js";
import type { OutsideCardDetails } from "../api/payments-api.js";
import type { BillUnsent } from "../api/payments-api.js";
import { billUnsentText } from "../state/bill-unsent.js";
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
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
import { clockUnusableText, currentLocale, overLimitText, t } from "../i18n/t.js";
import { tablesTitle } from "../state/floor-today.js";
import type { StringKey } from "../i18n/strings.js";
import { codeMessage } from "../i18n/codes.js";
import { trackDialog } from "./track-dialog.js";
import { CashPayHost, cashCheck, cashPayStyles, cashRows, figureRowsStyles } from "./cash-pay.js";
import { LANDSCAPE_PHONE, PHONE_WIDTH, POS_WIDE } from "./chooser-styles.js";
import { MediaQueryController } from "@waitron/ui";
import { orderColumnWidth } from "../screens/order-column-styles.js";
import { dockedPayPanelStyles } from "../screens/table-action-panel-placement.js";
import { pickableTables, tablePicker, tablePickerStyles } from "./table-picker.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

const ORDER_COLUMN_BESIDE = `${POS_WIDE} and (not (${LANDSCAPE_PHONE}))`;

/** What the collection window closed to: a receipt to make a full invoice, or the pay-later window. */
export type FindBillCloseDetail = { saleId: string } | { deferred: true };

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
    tablePickerStyles,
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
      /* One line wherever it sits: the tile's cap of half the space beside the icon would wrap the
         Spanish "for a company" hint at 320 px. */
      .actions wt-choice-tile::part(hint) {
        max-inline-size: none;
      }
      @media ${unsafeCSS(PHONE_WIDTH)} {
        .actions wt-choice-tile::part(hint) {
          flex-basis: 100%;
        }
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
      @media (min-width: 390px) {
        [data-cash-pay] wt-top-bar::part(back) {
          max-inline-size: none;
        }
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
  /** The floor Reopen bill lists, and why the app's reopen was refused: the window then shows its
   * body with that red line. */
  @property({ attribute: false }) reopen: FindBillReopenView = NO_REOPEN;
  /** Reopen bill's places are shown in place of the body. */
  @state() private choosingPlace = false;
  @state() private shownReopenRefusal: string | null = null;
  @state() private selected: BillLookupRow | null = null;
  @state() private method: "cash" | "card" = "cash";
  @state() private externalRef = "";
  @state() private outside: OutsideCardDetails = {};
  @state() private active = true;
  #generation = 0;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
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
    if (reason === "navigation" && this.#cash.shown) {
      await this.#leave!.request({ scopes: [this], reason, proceed: () => this.#backFromCash() });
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

  #cashShown = false;
  override updated(): void {
    if (this.#cashShown === this.#cash.shown) return;
    this.#cashShown = this.#cash.shown;
    this.#emit("find-bill-cash-change");
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("reopen") && this.reopen.refusal !== changed.get("reopen")?.refusal) {
      this.shownReopenRefusal = this.reopen.refusal;
      if (this.reopen.refusal !== null) this.choosingPlace = false;
    }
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

  /** Set by Full invoice instead or Defer payment: what the close asks the till to open. */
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
    return this.#owes(bill) ? this.#cash.toSend(bill.stillOwed) : bill.stillOwed;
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
    const { change, error, ready } = this.#cash.check(
      bill.stillOwed,
      this.#methods().includes("cash"),
    );
    return this.#cash.render({
      billName: bill.label ?? String(bill.invoiceNumber ?? bill.orderNumber),
      due: bill.stillOwed,
      change,
      error,
      refusal: this.#errorText(bill),
      notices: [],
      recovery: nothing,
      busy: this.busy,
      ready,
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
      .heading=${
        cash !== null ? "" : t(this.choosingPlace ? "find_bill.reopen_at" : "find_bill.title")
      }
      .dismissible=${!this.busy && !this.unconfirmed}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      @wt-close=${this.#closed}
    >
      ${
        cash ??
        (this.choosingPlace ? this.#places() : this.#sheet(bill, amount, methods, saleId, deferred))
      }
    </wt-dialog>`;
  }

  #pickReopen(detail: FindBillReopenPick): void {
    if (this.isConnected && this.active && !this.busy) this.#emit("find-bill-reopen", detail);
  }

  #openPlaces(): void {
    if (!this.isConnected || !this.active || this.busy || this.unconfirmed) return;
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

  #sheet(
    bill: BillLookupRow,
    amount: string,
    methods: readonly ("cash" | "card")[],
    saleId: string | undefined,
    deferred: boolean,
  ) {
    const reopen = bill.reopenElsewhere !== undefined && !this.unconfirmed;
    return html`<div class="body">
      <div class="summary">
        <span>${bill.invoiceNumber ?? bill.orderNumber} ${bill.label ?? ""}</span
        ><span>${tablesTitle(bill.tables)} ${bill.partyName ?? ""}</span
        ><strong>${t("find_bill.owes").replace("{amount}", amount)}</strong>
      </div>
      ${
        saleId === undefined && !deferred && !reopen
          ? nothing
          : html`<div class="actions" ?data-refusal-steps=${methods.length === 0}>
              ${
                saleId === undefined
                  ? nothing
                  : html`<wt-choice-tile
                      data-full-invoice-instead
                      size="row"
                      check-position="none"
                      chevron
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
                      chevron
                      .label=${t("deferred_close.title")}
                      .disabled=${this.busy}
                      @click=${() => this.#back({ deferred: true })}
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
                      .disabled=${this.busy || this.unconfirmed}
                      @click=${() => this.#openPlaces()}
                      ><wt-icon slot="leading" name="menu-map"></wt-icon
                    ></wt-choice-tile>`
              }
            </div>`
      }
      ${methods.length === 0 ? nothing : this.#methodFields(methods, bill)}
      <wt-form-actions
        ?stacked=${this.#phone.matches}
        .error=${
          this.shownReopenRefusal !== null
            ? codeMessage(this.shownReopenRefusal)
            : methods.length === 0 && !deferred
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
