import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import * as orderMoney from "./order-money.js";
import { ORDER_SETTLEMENT } from "../permission-continuation.js";
import { signInInPlace, panelReadFailure } from "@waitron/dashboard-kit";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { firstReadNotice, keptRead } from "@waitron/ui/src/first-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { dashboardReadError, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import {
  countryNameFor,
  recipientIdentifierLabel,
  shownRecipientAddress,
} from "@waitron/country-packs";
import {
  subscribeLocalDay,
  staffPresentationName,
  compareDecimal,
  decimal,
  expandDietaryDeclarations,
  formatMoney,
  formatNameWithQuantity,
  formatRecentMinute,
  multiplyDecimal,
  negateDecimal,
  resolveSnapshotText,
  toScale,
  type DietaryLabel,
} from "@waitron/shared";
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  terminalStep,
  draftScopeFor,
  type LeaveReason,
  ChangeObserver,
  MediaQueryController,
  saveFile,
  baseStyles,
  currentContentLanguages,
  TickingClock,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./invoice-email-dialog.js";
import type { InvoiceEmailDialog } from "./invoice-email-dialog.js";
import { DashboardQueries } from "../api/query-controller.js";
import { DRAWER_BREAKPOINT } from "../sidebar-fold.js";
import type { DashboardApi } from "../api/client.js";
import type {
  OrderDeliveries,
  OrderDeliveryAttempt,
  OrderDetailDto,
  OrderMoney,
  OrderInvoiceReferenceDto,
  OrderRefundDto,
  OrderRowDto,
} from "../api/orders-api.js";
import { allergenLabel } from "../i18n/domain.js";
import { holdReason } from "../i18n/a4-holds.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { invoicePreviewAddress } from "../navigation.js";

import { quantity } from "../quantity.js";

const money = (value: string) => formatMoney(value, currentLocale());

const senderLabel = (line: OrderDetailDto["lines"][number]) => {
  if (line.online) return html` · ${t("customer_menu.online")}`;
  if (line.creditedTo === null) return nothing;
  const name = line.creditedToName ?? t("orders.staff_unknown");
  return html` · ${fill("orders.detail.served_by", { name })}`;
};

const itemLabel = (line: OrderDetailDto["lines"][number]) => {
  const name = staffPresentationName(line);
  const amount = quantity(line.quantity);
  const unit = resolveSnapshotText(
    line.unitName ?? {},
    currentLocale(),
    currentContentLanguages().defaultLanguage,
  );
  return formatNameWithQuantity(amount, name, unit);
};
const differsFromListPrice = (line: OrderDetailDto["lines"][number]) =>
  line.listUnitPrice !== null &&
  compareDecimal(
    toScale(multiplyDecimal(decimal(line.listUnitPrice), decimal(line.quantity)), 2),
    decimal(line.total),
  ) !== 0;
const PAYMENT_STATES: Record<string, StringKey> = {
  pending: "orders.detail.payment_state_pending",
  received: "orders.detail.payment_state_received",
  failed: "orders.detail.payment_state_failed",
  declined: "orders.detail.payment_state_declined",
};
const REFUND_STATES: Record<string, StringKey> = {
  pending: "orders.detail.refund_state_pending",
  completed: "orders.detail.refund_state_completed",
  failed: "orders.detail.refund_state_failed",
};
const stateLabel = (state: string, names: Record<string, StringKey>) =>
  names[state] === undefined ? state : t(names[state]);

const PAYMENT_METHODS: Record<string, StringKey> = {
  cash: "orders.detail.cash",
  card: "orders.detail.card",
  booking_advance: "orders.detail.booking_payment",
};

function refundLine(paymentMethod: string, refund: OrderRefundDto) {
  const label =
    paymentMethod === "card" && refund.method === "cash"
      ? "orders.detail.refund_cash"
      : "orders.detail.refund";
  return html`<div>
    ${fill(label, { amount: money(refund.applied) })} ·
    ${fill("orders.detail.tip_returned", { amount: money(refund.tip) })} ·
    ${stateLabel(refund.state, REFUND_STATES)} · ${refund.reason}
  </div>`;
}

const DELIVERY_REREAD_MS = 5_000;

function deliveryWords(attempt: OrderDeliveryAttempt | null, mayHaveArrived: boolean): string {
  if (attempt === null) return t("orders.detail.delivery_none");
  if (attempt.lateSuccess && !mayHaveArrived) return t("orders.detail.delivery_late_success");
  const hold = attempt.printerHold;
  switch (attempt.status) {
    case "queued":
      return t(
        attempt.medium === "a4"
          ? "orders.detail.delivery_waiting_office"
          : attempt.medium === "receipt"
            ? "orders.detail.delivery_waiting_receipt"
            : "orders.detail.delivery_sending",
      );
    case "sending": {
      if (hold === null) return t("orders.detail.delivery_sending");
      const reason = holdReason(hold);
      return reason === undefined
        ? t("orders.detail.delivery_held_no_reason")
        : fill("orders.detail.delivery_held", { reason });
    }
    case "sent":
      return t(`orders.detail.delivery_sent_${attempt.medium}`);
    case "failed":
      return t(mayHaveArrived ? "orders.detail.delivery_unknown" : "orders.detail.delivery_failed");
    case "unknown":
      return t(
        hold === null ? "orders.detail.delivery_unknown" : "orders.detail.delivery_unknown_held",
      );
  }
}

function attemptLine(attempt: OrderDeliveryAttempt, mayExport: boolean, when: string): string {
  const parts = [
    when,
    t(`orders.detail.medium_${attempt.medium}`),
    t(`orders.detail.designation_${attempt.designation}`),
    t(
      attempt.lateSuccess
        ? "orders.detail.outcome_late_success"
        : attempt.status === "sending" && attempt.printerHold !== null
          ? "orders.detail.outcome_held"
          : `orders.detail.outcome_${attempt.status}`,
    ),
  ];
  if (attempt.personId !== null)
    parts.push(
      fill("orders.detail.requested_by", {
        name: attempt.personName ?? t("orders.staff_unknown"),
      }),
    );
  if (mayExport && attempt.invoiceRecipientEmail !== undefined)
    parts.push(
      fill("orders.detail.delivery_email_address", { address: attempt.invoiceRecipientEmail }),
    );
  return parts.join(" · ");
}

/** The words for each kind of reissue: with the credit as filed, and with its replacement. */
const REISSUE_WORDS = {
  receipt: ["orders.detail.reissued", "orders.detail.reissued_credit_replaced"],
  moved: ["orders.detail.moved", "orders.detail.moved_credit_replaced"],
  correctedDetails: [
    "orders.detail.details_corrected",
    "orders.detail.details_corrected_credit_replaced",
  ],
} as const satisfies Record<string, readonly [StringKey, StringKey]>;

function invoiceNumber(invoice: OrderInvoiceReferenceDto, canInspect: boolean) {
  const { number, issueDay, saleId } = invoice;
  return canInspect
    ? html`<a href=${invoicePreviewAddress(issueDay, issueDay, saleId)}>${number}</a>`
    : number;
}

function reissueLine(reissue: NonNullable<OrderDetailDto["reissue"]>, canInspect: boolean) {
  const [asFiled, replaced] =
    REISSUE_WORDS[
      reissue.moved ? "moved" : reissue.correctedDetails ? "correctedDetails" : "receipt"
    ];
  const { replacement } = reissue.credit;
  const parts: Record<string, string | TemplateResult> = {
    "{invoice}": invoiceNumber(reissue.invoice, canInspect),
    "{customer}": reissue.invoice.customer,
    "{credit}": invoiceNumber(reissue.credit, canInspect),
    ...(replacement !== null && { "{replacement}": invoiceNumber(replacement, canInspect) }),
  };
  return t(replacement === null ? asFiled : replaced)
    .split(/(\{\w+\})/)
    .map((part) => (Object.hasOwn(parts, part) ? parts[part] : part));
}

/** Newest first, as the server lists attempts. At one time an attempt comes before a download, and
 * each list keeps the order the server sent it in. */
function historyLines(
  history: OrderDeliveryAttempt[],
  downloads: OrderDetailDto["invoicePdfDownloads"],
  mayExport: boolean,
  date: (at: string) => string,
): string[] {
  return [
    ...history.map((attempt) => ({
      at: Date.parse(attempt.requestedAt),
      line: attemptLine(attempt, mayExport, date(attempt.requestedAt)),
    })),
    ...downloads.map((download) => ({
      at: Date.parse(download.requestedAt),
      line: fill("orders.detail.pdf_line", {
        date: date(download.requestedAt),
        name: download.personName ?? t("orders.staff_unknown"),
      }),
    })),
  ]
    .sort((a, b) => b.at - a.at)
    .map((entry) => entry.line);
}

function emailLabel(status: OrderDeliveries): StringKey {
  // Not from the resend offer, which the server withholds after `mail.address_refused`.
  const ended = status.current?.status === "failed" || status.current?.status === "unknown";
  if (!status.originalCompleted && status.current?.medium === "email" && ended) {
    return "orders.email_other";
  }
  return status.actions.email?.designation === "duplicate" ? "orders.email_copy" : "orders.email";
}

/** The name the server's `invoicePdfFileName` gives the file (`apps/server/src/orders-invoice-pdf.ts`). */
export function pdfFileName(invoiceNumber: string): string {
  const cut = invoiceNumber.lastIndexOf("/");
  const series = invoiceNumber.slice(0, cut).replace(/[^A-Za-z0-9_.-]/g, "_");
  return `${series}-${invoiceNumber.slice(cut + 1)}.pdf`;
}

function without(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const rest = new Set(ids);
  rest.delete(id);
  return rest;
}

@customElement("dashboard-order-detail-dialog")
export class OrderDetailDialog extends LitElement {
  readonly #phone = new MediaQueryController(this, DRAWER_BREAKPOINT);

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    FirstListRead.styles,
    orderMoney.moneyStyles,
    dashboardReadNoticeStyles,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) orderId: string | null = null;
  @property({ attribute: false }) opener?: () => HTMLElement | null;
  @property({ attribute: false }) mayReprint: (row: OrderRowDto) => boolean = () => false;
  /** The session holds `report.export`, which the PDF download and email need. */
  @property({ attribute: false }) mayExport = false;
  @property({ attribute: false })
  permissionContinuation?: import("@waitron/dashboard-kit").DashboardPermissionContinuation;
  @property({ attribute: false }) canInspectInvoices = false;
  @state() private balance: OrderMoney | null = null;
  @state() private detail: OrderDetailDto | null = null;
  @property({ attribute: false }) listFailure?: ReturnType<typeof dashboardReadError> & {
    retry: () => Promise<unknown>;
  };
  @state() private failure: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(
    this,
    () => this.orderId !== null && !this.detail && !this.failure,
  );
  @state() private refusal: string | null = null;
  /** The bills whose Download PDF request is still out. */
  @state() private downloadBusy: ReadonlySet<string> = new Set();
  @state() private emailAgainBusy: ReadonlySet<string> = new Set();
  readonly #reread = new TickingClock(this, DELIVERY_REREAD_MS, undefined, {
    startOnConnect: false,
    onTick: () => this.#readDeliveries(),
  });
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      const code = codeOf(error);
      if (code === "working_order.not_found" && this.orderId !== null) {
        const unavailable = new CustomEvent("order-unavailable", {
          cancelable: true,
          detail: this.orderId,
        });
        if (!this.dispatchEvent(unavailable)) return;
      }
      this.failure = { error };
    },
    () => {
      this.failure = null;
    },
  );

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("orderId")) return;
    this.#clearMoney();
    this.detail = null;
    this.failure = null;
    this.refusal = null;
    this.#emailDialog()?.dismiss();
    this.#syncReread();
    if (this.orderId === null) this.#queries.release("getOrder");
    else void this.#load();
  }
  @state() private settling = false;
  @state() private changedBalance: false | "refund" | "keep" = false;

  readonly #unanswered = new Map<string, Extract<orderMoney.Settlement, { paymentId: string }>>();

  private get unanswered() {
    return this.orderId && this.balance ? this.#unanswered.get(this.orderId) : undefined;
  }

  #balanceChanged(refund = true, code = "bill.overpaid_changed") {
    this.#closeCard();
    this.changedBalance = refund ? "refund" : "keep";
    this.refusal = codeMessage(code);
  }

  async #settle(request: orderMoney.Settlement) {
    const words = billMoneyWords(currentLocale());
    const failed = words["tender_refund.failed"];
    const continuation = this.permissionContinuation!;
    this.settling = true;
    this.refusal = null;
    try {
      const permission =
        "refund" in request && request.refund.manualConfirmed ? "sale.refund" : "payment.take";
      if (!continuation.snapshot().permissions.includes(permission)) {
        await signInInPlace(continuation, permission, {
          key: ORDER_SETTLEMENT,
          draft: this.#draft?.scope.id,
          value: request,
        });
        if (
          !this.isConnected ||
          this.orderId !== request.id ||
          !continuation.takeHandOver(ORDER_SETTLEMENT)
        )
          return;
      }
      if ("overpaid" in request && this.#pendingRefund()) return;
      if ("overpaid" in request && this.balance?.overpaid !== request.overpaid) {
        return this.#balanceChanged("refund" in request);
      }
      if ("refund" in request) {
        const { id, paymentId, refund } = request;
        this.#unanswered.set(id, request);
        const result = await this.api.refundOrderOverpayment(id, paymentId, refund);
        this.#unanswered.delete(id);
        if (this.orderId === id) {
          this.#closeCard();
          this.balance = { timeZone: this.balance?.timeZone, ...result.balance };
          if (result.refund.state === "failed")
            this.refusal =
              result.refund.refusalReason === "provider_balance_unavailable"
                ? failed + " " + words["refund.provider_balance_unavailable"]
                : failed;
        }
      } else if ("refundId" in request) {
        const { outcome } = await this.api.resolveOrderRefund(request.id, request.refundId);
        if (this.orderId === request.id && outcome === "failed") this.refusal = failed;
      } else {
        const { id, submissionId, overpaid } = request;
        const result = await this.api.keepOrderOverpayment(id, submissionId, overpaid);
        if (this.orderId === id) this.balance = { timeZone: this.balance?.timeZone, ...result };
      }
      this.api.liveData.invalidate([
        { type: "submissionId" in request ? "bill_kept_tips" : "refunds" },
      ]);
    } catch (error) {
      if (this.orderId !== request.id) return;
      if ("overpaid" in request && this.balance?.overpaid !== request.overpaid)
        return this.#balanceChanged("refund" in request);
      const code = codeOf(error);
      if ("refund" in request && (code.startsWith("connection.") || code === "server.internal")) {
        this.#closeCard();
        if (this.#pendingRefund()) this.#unanswered.delete(request.id);
        this.api.liveData.invalidate([{ type: "refunds" }]);
        return;
      }
      if ("refund" in request) this.#unanswered.delete(request.id);
      if (code === "bill.overpaid_changed" || code === "bill.not_overpaid") {
        this.api.liveData.invalidate([{ type: "refunds" }]);
        return this.#balanceChanged("refund" in request, code);
      }
      this.refusal = codeMessage(code);
    } finally {
      this.settling = false;
    }
  }

  #pendingRefund(balance = this.balance) {
    return balance?.payments.flatMap((p) => p.refunds).find((r) => r.state === "pending");
  }

  #checkAgain() {
    const refund = this.#pendingRefund();
    const retry = this.card ? undefined : this.unanswered;
    if (!this.permissionContinuation || this.changedBalance || !(refund || retry)) return nothing;
    return html`<wt-button
      variant="primary"
      .loading=${this.settling}
      @click=${() => {
        if (retry) void this.#settle(retry);
        else if (refund?.dashboard) void this.#settle({ id: this.orderId!, refundId: refund.id });
        else this.api.liveData.invalidate([{ type: "refunds" }]);
      }}
      >${t("payments.check_again")}</wt-button
    >`;
  }

  @state() private card: orderMoney.CardDraft | null = null;
  #submissionId?: string;
  @state() private attempted = false;
  #draft?: ReturnType<typeof draftScopeFor<orderMoney.CardDraft>>;

  #fields(balance: OrderMoney) {
    return orderMoney.cardFields(
      balance.refundDestinations?.overpaid ?? [],
      balance.payments,
      balance.overpaid,
      this.card,
      this.settling,
      (value) => {
        this.#submissionId = undefined;
        this.card = value;
      },
    );
  }

  #openCard(balance: OrderMoney) {
    const { value } = this.#fields(balance);
    this.card = value;
    this.refusal = null;
    this.#draft = draftScopeFor<orderMoney.CardDraft>(this, {
      id: this,
      current: () => this.card!,
      snapshot: (draft) => ({ ...draft }),
      equal: (a, b) =>
        a.paymentId === b.paymentId &&
        a.amount === b.amount &&
        !!a.terminal === !!b.terminal &&
        !!a.confirmed === !!b.confirmed,
      restore: (draft) => {
        this.card = draft;
      },
    });
    this.#draft.scope.commit(value);
  }

  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.settling &&
    (!this.#draft?.coordinator ||
      (await this.#draft.coordinator.request({ scopes: [this], reason, proceed() {} })) ===
        "proceeded");

  #closeCard() {
    if (this.card) this.refusal = null;
    this.#draft?.scope.dispose();
    this.#draft = undefined;
    this.#submissionId = undefined;
    this.attempted = false;
    this.card = null;
  }

  override disconnectedCallback() {
    this.#closeCard();
    super.disconnectedCallback();
  }

  #bill = "";
  #cardForm(balance: OrderMoney) {
    const fields = this.#fields(balance);
    const draft = this.card!;
    const total = money(fields.appliedAmount);
    const send = () => {
      if (!fields.valid || this.settling) return;
      if (fields.manual && !draft.terminal) {
        this.card = { ...draft, terminal: true };
        return;
      }
      if (fields.manual && !draft.confirmed) {
        this.attempted = true;
        return;
      }
      void this.#settle({
        id: this.orderId!,
        paymentId: draft.paymentId,
        overpaid: balance.overpaid,
        refund: {
          submissionId: (this.#submissionId ??= crypto.randomUUID()),
          appliedAmount: fields.appliedAmount,
          reason: t("sales.overpaid"),
          ...(fields.manual ? { manualConfirmed: true } : {}),
        },
      });
    };
    const step = draft.terminal
      ? terminalStep({
          total,
          locale: currentLocale(),
          confirmed: !!draft.confirmed,
          attempted: this.attempted,
          sending: this.settling,
          backLabel: t("action.back"),
          cancelSlot: "cancel",
          confirm: (confirmed) => {
            this.card = { ...draft, confirmed };
          },
          back: () => {
            this.attempted = false;
            this.card = { paymentId: draft.paymentId, amount: draft.amount };
          },
          record: send,
        })
      : null;
    return html`<wt-dialog
      form-width
      .open=${true}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#closeCard();
      }}
      .beforeClose=${this.#beforeClose}
      heading=${fill("orders.detail.overpaid_title", { amount: money(balance.overpaid), bill: this.#bill })}
    >
      <div class="body-step">${step?.body ?? fields.body}</div>
      <wt-form-actions slot="footer" .error=${this.refusal ?? ""}>
        ${!step && fields.remainder ? html`<p data-left slot="above">${fields.remainder}</p>` : nothing}
        ${
          step?.footer.others ??
          html`<wt-button
            slot="cancel"
            variant="secondary"
            @click=${async () => {
              if (await this.#beforeClose("cancel")) this.#closeCard();
            }}
            >${t("action.cancel")}</wt-button
          >`
        }
        ${step?.footer.main ?? html`<wt-button variant="primary" data-send-card .disabled=${!fields.valid || this.settling} .loading=${this.settling} @click=${send}>${fill("orders.detail.refund_card", { amount: total })}</wt-button>`}
      </wt-form-actions>
    </wt-dialog>`;
  }

  #settlement(balance: OrderMoney) {
    if (
      !this.permissionContinuation ||
      this.changedBalance ||
      this.unanswered ||
      Number(balance.overpaid) <= 0 ||
      this.#pendingRefund()
    )
      return nothing;
    return orderMoney.settlementButtons(
      balance,
      this.settling,
      () => this.#openCard(balance),
      () =>
        void this.#settle({
          id: this.orderId!,
          submissionId: crypto.randomUUID(),
          overpaid: balance.overpaid,
        }),
    );
  }

  #clearMoney() {
    this.#closeCard();
    this.changedBalance = false;
    this.#queries.release("getOrderMoney");
    this.balance = null;
  }

  #load() {
    return this.#queries
      .watch("getOrder", [this.orderId!], (detail) => {
        this.failure = null;
        this.detail = detail;
        this.#syncReread();
        if (detail.row.kind !== "bill" || detail.row.status !== "paid") {
          this.#clearMoney();
          return;
        }
        void this.#queries
          .watch("getOrderMoney", [detail.row.id], (balance) => {
            if (
              this.#pendingRefund(balance) ||
              this.#unanswered.get(detail.row.id)?.overpaid !== balance.overpaid
            )
              this.#unanswered.delete(detail.row.id);
            if (this.card && this.#pendingRefund(balance)) this.#closeCard();
            else if (this.card && !this.settling && this.balance?.overpaid !== balance.overpaid) {
              this.#balanceChanged();
            }
            const { orderNumber, counter, label } = detail.row;
            const name = balance.billName ?? (counter ? label || null : null);
            this.#bill = orderMoney.billLabel(name, balance.billNumber, orderNumber);
            this.balance = balance;
            const request = this.permissionContinuation?.takeHandOver(ORDER_SETTLEMENT) as
              orderMoney.Settlement | undefined;
            if (request?.id === detail.row.id) void this.#settle(request);
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
  }

  #syncReread(): void {
    const status = this.detail?.deliveries?.current?.status;
    if (status === "queued" || status === "sending") this.#reread.start();
    else this.#reread.stop();
  }

  #readDeliveries(): void {
    this.api.liveData.invalidate([{ type: "invoice_deliveries" }]);
  }

  #busy(ids: ReadonlySet<string>): boolean {
    return this.orderId !== null && ids.has(this.orderId);
  }

  async #emailAgain(deliveryId: string): Promise<void> {
    const id = this.orderId;
    if (id === null || this.emailAgainBusy.has(id)) return;
    this.emailAgainBusy = new Set(this.emailAgainBusy).add(id);
    this.refusal = null;
    try {
      await this.api.retryOrderEmailDelivery(id, deliveryId, crypto.randomUUID());
    } catch (error) {
      if (this.orderId === id) this.refusal = codeMessage(codeOf(error));
    } finally {
      this.emailAgainBusy = without(this.emailAgainBusy, id);
      this.#readDeliveries();
    }
  }

  #emailDialog(): InvoiceEmailDialog | null {
    return this.renderRoot?.querySelector("dashboard-invoice-email-dialog") ?? null;
  }

  async #downloadPdf(invoiceNumber: string): Promise<void> {
    const id = this.orderId;
    if (id === null || this.downloadBusy.has(id)) return;
    this.downloadBusy = new Set(this.downloadBusy).add(id);
    this.refusal = null;
    try {
      const file = await this.api.downloadOrderInvoicePdf(id);
      saveFile(file, pdfFileName(invoiceNumber));
      this.api.liveData.invalidate([{ type: "invoice_pdf_downloads" }]);
    } catch (error) {
      if (this.orderId === id) this.refusal = codeMessage(codeOf(error));
    } finally {
      this.downloadBusy = without(this.downloadBusy, id);
    }
  }

  /** Carries the detail's row: the open bill may have left the Orders list's loaded page. */
  #ask(name: "order-reprint" | "order-invoice-print", row: OrderRowDto): void {
    if (this.orderId === null) return;
    this.dispatchEvent(
      new CustomEvent(name, {
        detail: { row },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #renderDeliveries(status: OrderDeliveries, downloads: OrderDetailDto["invoicePdfDownloads"]) {
    const lateAttempt = status.history.some((attempt) => attempt.lateSuccess);
    const mayHaveArrived = lateAttempt && !status.originalCompleted;
    const currentStatus = status.current?.status;
    const askToCheck =
      mayHaveArrived && (currentStatus === "failed" || currentStatus === "unknown");
    return html`<section>
      <h3>${t("orders.detail.delivery")}</h3>
      <p data-test="delivery-status">${deliveryWords(status.current, mayHaveArrived)}</p>
      ${
        lateAttempt && (mayHaveArrived || !status.current?.lateSuccess)
          ? html`<p data-test="delivery-late-success">
              ${t("orders.detail.delivery_late_success_earlier")}
            </p>`
          : nothing
      }
      ${
        askToCheck
          ? html`<p data-test="delivery-late-check">${t("orders.detail.delivery_late_check")}</p>`
          : nothing
      }
      ${
        status.history.length + downloads.length > 0
          ? html`<ul data-test="delivery-history">
              ${historyLines(status.history, downloads, this.mayExport, this.#date).map(
                (line) => html`<li>${line}</li>`,
              )}
            </ul>`
          : nothing
      }
    </section>`;
  }

  #renderActions(detail: OrderDetailDto) {
    const status = detail.deliveries;
    const invoiceNumber = detail.row.invoiceNumber;
    const delivery = !!status && invoiceNumber !== null;
    const retryId = status?.actions.retryOriginal?.medium === "email" ? status.current?.id : null;
    return [
      delivery && status.actions.print
        ? html`<wt-button
            variant="secondary"
            data-test="print-invoice"
            @click=${() => this.#ask("order-invoice-print", detail.row)}
            >${t("orders.print_document.title_dialog")}</wt-button
          >`
        : null,
      delivery && this.mayExport && retryId
        ? html`<wt-button
            variant="secondary"
            data-test="email-again"
            ?loading=${this.#busy(this.emailAgainBusy)}
            @click=${() => void this.#emailAgain(retryId)}
            >${t("orders.email_again")}</wt-button
          >`
        : null,
      delivery && this.mayExport && status.actions.email
        ? html`<wt-button
            variant="secondary"
            data-test="email-invoice"
            @click=${() =>
              this.#emailDialog()?.show(
                this.orderId!,
                status.actions.email?.designation === "duplicate",
              )}
            >${t(emailLabel(status))}</wt-button
          >`
        : null,
      delivery && this.mayExport
        ? html`<wt-button
            variant="secondary"
            data-test="download-pdf"
            ?loading=${this.#busy(this.downloadBusy)}
            @click=${() => void this.#downloadPdf(invoiceNumber)}
            >${t("orders.download_pdf")}</wt-button
          >`
        : null,
      this.mayReprint(detail.row) && detail.row.invoiceType !== "F1"
        ? html`<wt-button variant="secondary" @click=${() => this.#ask("order-reprint", detail.row)}
            >${t("orders.print_document.title_dialog")}</wt-button
          >`
        : null,
    ];
  }

  #nutrition(nutrition: OrderDetailDto["lines"][number]["sentNutrition"]) {
    if (nutrition === null)
      return html`<div class="nutrition" data-sent-nutrition>
        ${t("orders.detail.sent_not_recorded")}
      </div>`;
    const allergens =
      nutrition.allergens === null
        ? t("editor.allergens_unreviewed")
        : Object.keys(nutrition.allergens).length === 0
          ? t("editor.nutrition.contains_none")
          : Object.entries(nutrition.allergens)
              .map(([code, entry]) => allergenLabel(code, entry))
              .join(", ");
    return html`<div class="nutrition" data-sent-nutrition>
      <div>${t("orders.detail.recorded_when_sent")}</div>
      <div>${t("product.allergens")}: ${allergens}</div>
      ${
        nutrition.dietaryDeclarations.length === 0
          ? nothing
          : html`<div>
              ${t("product.dietary_info")}:
              ${expandDietaryDeclarations(nutrition.dietaryDeclarations as DietaryLabel[])
                .map((label) => t(`editor.diet.${label}`))
                .join(", ")}
            </div>`
      }
    </div>`;
  }

  #notice() {
    const failure = this.failure;
    const missing = failure && codeOf(failure.error) === "working_order.not_found";
    const order =
      failure && !missing
        ? dashboardReadError(failure.error, t("orders.detail_load_failed"))
        : undefined;
    const list = this.listFailure;
    const panel = panelReadFailure(order, list);
    return html`
      ${missing ? html`<p data-test="read-failed" role="alert">${codeMessage("working_order.not_found")}</p>` : nothing}
      ${panel ? firstReadNotice(panel.unreachable ? "unreachable" : { failed: panel.message }, readStateCopy(currentLocale()), () => Promise.all([order && this.#load(), list?.retry()]), true) : nothing}
    `;
  }

  #date = (at: string) =>
    formatRecentMinute(at, currentLocale(), { timeZone: this.balance?.timeZone });
  override render() {
    const detail = this.detail;
    const notice = this.#notice();
    const date = this.#date;
    return html`<wt-dialog
        class="details"
        ?form-width=${!detail}
        .open=${this.orderId !== null}
        heading=${t("orders.view")}
        .description=${detail && this.balance ? [detail.row.counter ? t("orders.counter") : detail.row.tables.join(", "), this.#bill, date(detail.row.at)].filter(Boolean).join(" · ") : ""}
        .opener=${this.opener?.() ?? null}
      >
        <slot></slot>
        ${keptRead(
          notice,
          detail
            ? html`
                ${
                  this.balance
                    ? html`<section class="payments">
                        ${orderMoney.history(this.balance)} ${this.#settlement(this.balance)}
                      </section>`
                    : nothing
                }
                <section>
                  <h3>${t("orders.detail.lines")}</h3>
                  <ul>
                    ${detail.lines.map((line) => html`<li>${itemLabel(line)} — ${money(line.total)}${differsFromListPrice(line) ? html` (${fill("orders.detail.was", { price: money(line.listUnitPrice!) })})` : nothing}${senderLabel(line)}${line.sent ? this.#nutrition(line.sentNutrition) : nothing}</li>`)}
                    ${detail.discounts.map((discount) => html`<li data-pending-discount>${fill("orders.detail.pending_discount", { name: discount.reasonName, amount: money(negateDecimal(decimal(discount.takes))) })}</li>`)}
                  </ul>
                </section>
                <section>
                  <h3>${t("orders.detail.invoices")}</h3>
                  <ul>
                    ${detail.invoices.map(
                      (invoice) =>
                        html`<li>
                          ${invoice.kind === "corrective" ? t(`orders.detail.${invoice.cancellation ? "cancellation" : "corrective"}_${invoice.invoiceType === "R5" ? "receipt" : "invoice"}`) : invoice.kind === "replacement" ? t(`orders.detail.replacement_${invoice.invoiceType === "R5" ? "receipt" : "invoice"}`) : invoice.invoiceType === "F1" ? t("orders.invoice_full") : t("orders.print_document.receipt")}
                          ${invoiceNumber(invoice, this.canInspectInvoices)} ·
                          ${date(invoice.issuedAt)} ·
                          ${money(invoice.total)}${invoice.rungBy === null ? nothing : html` · ${fill("orders.detail.rung_by", { name: invoice.rungBy })}`}${
                            invoice.invoiceType === "F1" && invoice.taxpayerDomicile !== undefined
                              ? html`<div>
                                  ${t("orders.detail.issuer_address")}: ${invoice.taxpayerDomicile}
                                </div>`
                              : nothing
                          }${
                            invoice.recipient === undefined
                              ? nothing
                              : html`<div>
                                    ${t("orders.detail.customer")}: ${invoice.recipient.legalName} ·
                                    ${invoice.recipient.identifierType && invoice.recipient.identifierType !== "tax-number" ? `${recipientIdentifierLabel(invoice.recipient.identifierType, currentLocale())}: ` : nothing}${invoice.recipient.taxId}
                                  </div>
                                  <div>
                                    ${shownRecipientAddress(invoice.recipient.address, invoice.recipient.countryCode)}
                                  </div>
                                  <div>
                                    ${countryNameFor(invoice.recipient.countryCode, currentLocale())}
                                  </div>`
                          }
                        </li>`,
                    )}
                    ${
                      detail.reissue
                        ? html`<li data-reissue>
                            ${reissueLine(detail.reissue, this.canInspectInvoices)}
                          </li>`
                        : nothing
                    }
                  </ul>
                </section>
                ${
                  this.balance
                    ? nothing
                    : html`<section>
                        <h3>${t("orders.detail.payments")}</h3>
                        <ul>
                          ${detail.tenders.map((tender) => (tender.method === "deferred" ? html`<li>${t("orders.detail.deferred_payment")} ${money(tender.amount)}</li>` : html`<li>${tender.method === "cash" ? t("orders.detail.cash") : t("orders.detail.card")} ${money(tender.amount)} · ${fill("orders.detail.tip", { amount: money(tender.tip) })}${tender.refunds?.map((refund) => refundLine(tender.method, refund))}</li>`))}${detail.payments.map((payment) => html`<li>${t(PAYMENT_METHODS[payment.method] ?? "orders.detail.card")} ${money(payment.applied)} · ${fill("orders.detail.tip", { amount: money(payment.tip) })} · ${stateLabel(payment.state, PAYMENT_STATES)} · ${t("orders.detail.before_invoice")} · ${date(payment.createdAt)}${payment.refunds.map((refund) => refundLine(payment.method, refund))}</li>`)}
                        </ul>
                      </section>`
                }
                ${
                  detail.party
                    ? html`<section>
                        <h3>${t("orders.detail.party")}</h3>
                        <p>
                          ${detail.party.name ?? t("orders.detail.unnamed_party")}${detail.party.tables.length ? html` · ${detail.party.tables.join(", ")}` : nothing}${detail.party.guestCount === null ? nothing : html` · ${fill("orders.detail.guests", { count: String(detail.party.guestCount) })}`}
                        </p>
                        <p>
                          ${fill("orders.detail.opened_closed", { opened: date(detail.party.openedAt), by: detail.party.openedBy ?? t("orders.staff_unknown"), closed: detail.party.closedAt === null ? "—" : date(detail.party.closedAt) })}${detail.party.closedAt === null ? nothing : fill("orders.detail.closed_by", { name: detail.party.closedBy ?? t("orders.staff_unknown") })}
                        </p>
                      </section>`
                    : nothing
                }
                ${
                  detail.departure
                    ? html`<section>
                        <h3>${t("orders.detail.departure")}</h3>
                        <p>
                          ${fill("orders.detail.departure_line", { date: date(detail.departure.recordedAt), reason: detail.departure.reason, recorder: detail.departure.recordedBy ?? t("orders.staff_unknown"), approver: detail.departure.authorizedBy ?? t("orders.staff_unknown"), amount: money(detail.departure.amount) })}
                        </p>
                      </section>`
                    : nothing
                }
                ${
                  detail.reprints.length > 0
                    ? html`<section>
                        <h3>${t("orders.detail.copies")}</h3>
                        <ul>
                          ${detail.reprints.map((copy) => html`<li>${fill("orders.detail.copy_line", { date: date(copy.requestedAt), name: copy.personName ?? t("orders.staff_unknown"), printer: copy.printerName })}</li>`)}
                        </ul>
                      </section>`
                    : nothing
                }
                ${detail.deliveries ? this.#renderDeliveries(detail.deliveries, detail.invoicePdfDownloads) : nothing}
              `
            : !this.failure
              ? this.#firstRead.render()
              : nothing,
        )}
        <wt-form-actions
          slot="footer"
          .stacked=${this.#phone.matches}
          .error=${this.unanswered && !this.settling ? t("orders.detail.unanswered") : this.card || this.changedBalance === "refund" ? "" : (this.refusal ?? "")}
        >
          <wt-button
            slot="cancel"
            variant="secondary"
            @click=${(event: Event) =>
              void (event.currentTarget as HTMLElement)
                .closest("wt-dialog")
                ?.requestClose("cancel")}
            >${t("action.close")}</wt-button
          >
          ${detail && !this.changedBalance ? this.#renderActions(detail) : nothing}
          ${this.#checkAgain()}
        </wt-form-actions> </wt-dialog
      >${
        this.changedBalance === "refund"
          ? orderMoney.changedRefund(this.refusal!, () => {
              this.changedBalance = false;
              this.refusal = null;
            })
          : nothing
      }${this.card && this.balance ? this.#cardForm(this.balance) : nothing}${
        this.mayExport
          ? html`<dashboard-invoice-email-dialog
              .api=${this.api}
              @invoice-email-requested=${() => this.#readDeliveries()}
            ></dashboard-invoice-email-dialog>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-order-detail-dialog": OrderDetailDialog;
  }
}
