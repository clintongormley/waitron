import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { billMoneyWords } from "@waitron/ui/src/i18n/bill-money-strings.js";
import * as orderMoney from "./order-money.js";
import * as orderReopen from "./order-reopen.js";
import { guestFacts, orderPlace } from "./order-guest.js";
import { ORDER_SETTLEMENT } from "../permission-continuation.js";
import { panelReadFailure } from "@waitron/dashboard-kit";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { firstReadNotice, keptRead } from "@waitron/ui/src/first-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { dashboardReadError, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import {
  subscribeLocalDay,
  compareDecimal,
  decimal,
  expandDietaryDeclarations,
  formatMoney,
  formatRecentMinute,
  multiplyDecimal,
  negateDecimal,
  toScale,
  type DietaryLabel,
} from "@waitron/shared";
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  terminalNotice,
  refundFooter,
  rememberRefundDrawer,
  terminalStep,
  draftScopeFor,
  type LeaveReason,
  ChangeObserver,
  MediaQueryController,
  saveFile,
  detailListStyles,
  baseStyles,
  TickingClock,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "./invoice-email-dialog.js";
import { payWindow } from "./order-pay.js";
import type { InvoiceEmailDialog } from "./invoice-email-dialog.js";
import { DashboardQueries } from "../api/query-controller.js";
import { DRAWER_BREAKPOINT } from "../sidebar-fold.js";
import type { DashboardApi } from "../api/client.js";
import type {
  OrderDeliveries,
  OrderDeliveryAttempt,
  OrderDetailDto,
  OrderMoney,
  OrderRowDto,
} from "../api/orders-api.js";
import { allergenLabel } from "../i18n/domain.js";
import { deliveryWords, attemptLine, emailLabel } from "./order-detail-dialog-delivery.js";
import { invoiceLines, invoiceNumber } from "./order-detail-dialog-invoices.js";
import { itemLabel, takenOffSections } from "./order-detail-dialog-taken-off.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

const money = (value: string) => formatMoney(value, currentLocale());

function partyClosing(detail: OrderDetailDto, closed: string) {
  if (detail.party?.closedAtDayClose) return fill("orders.detail.when_day_closed", { closed });
  const name = detail.party?.closedAutomatically
    ? t("customer_menu.online")
    : (detail.party?.closedBy ?? t("orders.staff_unknown"));
  return fill("orders.detail.closed_by", { closed, name });
}

const senderLabel = (line: OrderDetailDto["lines"][number]) => {
  if (line.online) return html` · ${t("customer_menu.online")}`;
  if (line.creditedTo === null) return nothing;
  const name = line.creditedToName ?? t("orders.staff_unknown");
  return html` · ${fill("orders.detail.served_by", { name })}`;
};

const differsFromListPrice = (line: OrderDetailDto["lines"][number]) =>
  line.listUnitPrice !== null &&
  compareDecimal(
    toScale(multiplyDecimal(decimal(line.listUnitPrice), decimal(line.quantity)), 2),
    decimal(line.total),
  ) !== 0;
const DELIVERY_REREAD_MS = 5_000;

/** The words for each kind of reissue: with the credit as filed, and with its replacement. */
const REISSUE_WORDS = {
  receipt: ["orders.detail.reissued", "orders.detail.reissued_credit_replaced"],
  moved: ["orders.detail.moved", "orders.detail.moved_credit_replaced"],
  correctedDetails: [
    "orders.detail.details_corrected",
    "orders.detail.details_corrected_credit_replaced",
  ],
} as const satisfies Record<string, readonly [StringKey, StringKey]>;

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
  const text = t(replacement === null ? asFiled : replaced)
    .split(/(\{\w+\})/)
    .map((part) => (Object.hasOwn(parts, part) ? parts[part] : part));
  return html`<li data-reissue>${text}</li>`;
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
    detailListStyles,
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
    onTick: () =>
      this.api.liveData.invalidate([
        { type: orderMoney.waitingForDrawer(this.balance) ? "print_jobs" : "invoice_deliveries" },
      ]),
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
    const { balance } = this;
    const payable =
      balance && this.#settles(balance) && orderReopen.takesPayment(balance, this.#reopened);
    if (this.paying && !this.settling && !payable) this.#closePay();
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
  @state() private settling: orderMoney.Settlement | orderReopen.BillChange | null = null;
  @state() private paying = false;
  @state() private changedBalance: false | "refund" | "keep" = false;
  readonly #unanswered = new Map<string, orderMoney.Retry | orderReopen.BillChange>();

  private get unanswered() {
    return this.orderId && this.balance ? this.#unanswered.get(this.orderId) : undefined;
  }

  #balanceChanged(refund = true, code = "bill.overpaid_changed", tip = false) {
    this.#closeCard();
    this.changedBalance = refund ? "refund" : "keep";
    this.refusal = tip
      ? billMoneyWords(currentLocale())["find_page.tip_changed"]
      : codeMessage(code);
  }

  async #changeBill(request: orderReopen.BillChange) {
    const { id } = request;
    const shown = () => this.isConnected && this.orderId === id;
    this.settling = request;
    this.refusal = null;
    const outcome = await orderReopen.sendBillChange(
      this.api,
      this.permissionContinuation!,
      request,
      shown,
      this.renderRoot.querySelector("dashboard-order-pay") ?? undefined,
    );
    const refused = typeof outcome === "object";
    if (outcome === "unanswered") this.#unanswered.set(id, request);
    this.api.liveData.invalidate([{ type: "working_orders" }]);
    if (refused || outcome === "done") {
      this.#unanswered.delete(id);
      for (const read of ["getOrder", "getOrderMoney"] as const) await this.#queries.settled(read);
    }
    const done = refused ? orderReopen.standsAs(request, this.#reopened) : outcome === "done";
    if (shown() && refused && !done) this.refusal = outcome.refusal;
    this.settling = null;
    const button = orderReopen.nextButton(request);
    if (shown() && (done || this.shadowRoot?.activeElement?.matches(button)))
      this.#closePay(button);
  }

  #closePay(next = orderReopen.PAY) {
    this.paying = false;
    this.#returnToBill(next);
  }
  readonly #pay = {
    edited: () => void (this.refusal = null),
    close: () => {
      this.refusal = null;
      this.#closePay();
    },
    send: (payment: orderReopen.ReopenedPayment) =>
      void this.#settle({ id: this.orderId!, ...payment }),
  };

  async #settle(request: orderMoney.Settlement | orderReopen.BillChange) {
    if (this.settling || !this.balance) return;
    if ("change" in request) return this.#changeBill(request);
    if (
      this.detail?.row.status !== "paid" &&
      !("refundId" in request || ("target" in request && request.target.kind === "overpaid"))
    )
      return;
    const words = billMoneyWords(currentLocale());
    const failed = words["tender_refund.failed"];
    const continuation = this.permissionContinuation!;
    this.settling = request;
    this.refusal = null;
    try {
      if (!orderMoney.permitted(continuation, request)) {
        await orderMoney.authorize(continuation, request, this.#draft?.scope.id);
        if (
          !this.isConnected ||
          this.orderId !== request.id ||
          !continuation.takeHandOver(ORDER_SETTLEMENT)
        )
          return;
      }
      if (!("refundId" in request) && orderMoney.pendingRefund(this.balance)) return;
      if (orderMoney.stale(request, this.balance)) {
        return this.#balanceChanged(
          "refund" in request,
          undefined,
          "target" in request && request.target.kind === "keptTip",
        );
      }
      if ("refund" in request) {
        const { id, paymentId, refund } = request;
        this.#unanswered.set(id, request);
        const result = await this.api.refundOrderOverpayment(id, paymentId, refund);
        if (refund.drawer && result.refund.state === "completed")
          rememberRefundDrawer(refund.drawer);
        if (this.orderId === id) {
          this.#closeCard();
          this.balance = orderMoney.updatedBalance(this.balance, result.balance);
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
        if (this.orderId === id) this.balance = orderMoney.updatedBalance(this.balance, result);
      }
      this.#unanswered.delete(request.id);
      this.api.liveData.invalidate([
        { type: "submissionId" in request ? "bill_kept_tips" : "refunds" },
      ]);
    } catch (error) {
      const reason = codeOf(error);
      const code = reason === "bill.changed" ? "bill.overpaid_changed" : reason;
      const noAnswer = orderMoney.unanswered(code);
      if (noAnswer && "submissionId" in request) this.#unanswered.set(request.id, request);
      if (this.orderId !== request.id) return;
      if (code === "bill.refund_confirmed" || code === "bill.refund_not_sent") {
        this.#unanswered.delete(request.id);
        if (code === "bill.refund_confirmed" || orderMoney.stale(request, this.balance)) {
          this.#balanceChanged("refund" in request);
          this.api.liveData.invalidate([{ type: "refunds" }]);
        }
        this.refusal = codeMessage(
          code,
          undefined,
          (error as { params?: Record<string, unknown> }).params,
        );
        return;
      }
      if (!(noAnswer && "submissionId" in request) && orderMoney.stale(request, this.balance))
        return this.#balanceChanged(
          "refund" in request,
          undefined,
          "target" in request && request.target.kind === "keptTip",
        );
      if (noAnswer) this.api.liveData.invalidate([{ type: "refunds" }]);
      if (!("refundId" in request) && noAnswer) {
        this.#closeCard();
        if (this.balance && orderMoney.answered(request, this.balance, false))
          this.#unanswered.delete(request.id);
        return;
      }
      this.#unanswered.delete(request.id);
      if (code === "drawer.assignment_changed" && this.card) {
        this.#submissionId = undefined;
        this.card = { ...this.card, drawer: "", unavailable: true };
        void this.updateComplete.then(() => this.renderRoot.querySelector("wt-combobox")?.focus());
        this.attempted = true;
        this.api.liveData.invalidate([{ type: "refunds" }]);
        return;
      }
      const tipChanged =
        "target" in request &&
        request.target.kind === "keptTip" &&
        (code === "bill.refund_exceeds_payment" || code === "bill.overpaid_changed");
      if (tipChanged || code === "bill.overpaid_changed" || code === "bill.not_overpaid") {
        this.api.liveData.invalidate([{ type: "refunds" }]);
        return this.#balanceChanged("refund" in request, code, tipChanged);
      }
      this.refusal = orderMoney.refusalText(code);
    } finally {
      this.settling = null;
      if (this.shadowRoot?.activeElement?.matches("[data-keep-tip]"))
        this.#returnToBill("[data-keep-tip]");
    }
  }

  #checkAgain() {
    const refund = orderMoney.pendingRefund(this.balance);
    const retry = this.card ? undefined : this.unanswered;
    if (!this.permissionContinuation || this.changedBalance || !(refund || retry)) return nothing;
    return html`<wt-button
      variant="primary"
      .loading=${!!this.settling}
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
    return orderMoney.refundFields(
      balance,
      this.card,
      !!this.settling,
      (value) => {
        this.#submissionId = undefined;
        this.refusal = null;
        this.#limitNotice = "";
        this.card = value;
      },
      this.attempted,
    );
  }

  #openCard(balance: OrderMoney) {
    this.#limitNotice = "";
    const { value } = this.#fields(balance);
    this.card = value;
    this.refusal = null;
    this.#draft = draftScopeFor<orderMoney.CardDraft>(this, {
      id: this,
      current: () => this.card!,
      snapshot: (draft) => ({ ...draft }),
      equal: orderMoney.sameCardDraft,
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

  #returnToBill(selector = "[data-refund-card]") {
    void this.updateComplete.then(() => {
      if (!this.orderId || this.card || this.changedBalance === "refund") return;
      const button = this.renderRoot.querySelector<HTMLElement>(selector);
      if (button) button.focus();
      else this.renderRoot.querySelector("wt-dialog")?.focusHeading();
    });
  }

  #closeCard() {
    if (this.card) {
      this.refusal = null;
      const dialog = this.renderRoot.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
        "wt-dialog[form-width]:not(.details)",
      );
      if (dialog) dialog.open = false;
      this.card = null;
      this.#returnToBill();
    }
    this.#draft?.scope.dispose();
    this.#draft = undefined;
    this.#submissionId = undefined;
    this.attempted = false;
  }

  override disconnectedCallback() {
    this.#closeCard();
    super.disconnectedCallback();
  }

  #limitNotice = "";
  #bill = "";
  #cardForm(balance: OrderMoney) {
    const fields = this.#fields(balance);
    const draft = this.card!;
    const total = money(fields.appliedAmount);
    const send = () => {
      if (this.settling) return;
      if (!fields.valid) {
        this.attempted = true;
        this.renderRoot.querySelector("wt-price-input")?.focus();
        return;
      }
      if (fields.missingDrawer) {
        this.attempted = true;
        this.renderRoot.querySelector("wt-combobox")?.focus();
        return;
      }
      if (fields.manual && !draft.terminal) {
        this.attempted = false;
        this.card = { ...draft, terminal: true };
        void this.updateComplete.then(() => this.renderRoot.querySelector("wt-switch")?.focus());
        return;
      }
      if (fields.manual && !draft.confirmed) {
        this.attempted = true;
        return;
      }
      void this.#settle({
        id: this.orderId!,
        paymentId: fields.paymentId,
        needsRefund: fields.needsRefund,
        target: fields.target,
        refund: fields.request((this.#submissionId ??= crypto.randomUUID())),
      });
    };
    const step = draft.terminal
      ? terminalStep({
          total,
          locale: currentLocale(),
          confirmed: !!draft.confirmed,
          attempted: this.attempted,
          sending: !!this.settling,
          backLabel: t("action.back"),
          cancelSlot: "cancel",
          confirm: (confirmed) => {
            this.card = { ...draft, confirmed };
          },
          back: () => {
            this.attempted = false;
            this.card = { ...draft, terminal: false, confirmed: false };
            void this.updateComplete.then(() =>
              this.renderRoot.querySelector("wt-price-input")?.focus(),
            );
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
      heading=${fields.title(this.#bill)}
    >
      <div class="body-step">
        <span data-refund-limit role="status">${this.#limitNotice}</span>
        ${terminalNotice(this.api, this.orderId!, currentLocale(), draft.terminal ? fields.appliedAmount : undefined)}${step?.body ?? fields.body}
      </div>
      ${refundFooter(
        html`<wt-form-actions .error=${this.refusal ?? fields.refusal}>
          ${step ? nothing : html`<p data-left-room ?data-left=${!!fields.remainder} slot="above">${fields.remainder || "\u00a0"}</p>`}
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
          ${step?.footer.main ?? html`<wt-button variant="primary" data-send-card .disabled=${(this.attempted && (!fields.valid || fields.missingDrawer)) || !!this.settling} .loading=${!!this.settling} @click=${send}>${fields.button}</wt-button>`}
        </wt-form-actions>`,
      )}
    </wt-dialog>`;
  }

  get #reopened() {
    return this.detail?.row.status !== "paid";
  }

  #settles(balance: OrderMoney) {
    const open = this.permissionContinuation && !this.changedBalance && !this.unanswered;
    return !!open && !balance.unansweredCopy && !orderMoney.pendingRefund(balance);
  }

  #settlement(balance: OrderMoney) {
    if (!this.#settles(balance)) return nothing;
    const reopened = this.#reopened;
    return html`${orderMoney.settlementButtons(
      balance,
      this.settling,
      () => this.#openCard(balance),
      reopened
        ? undefined
        : () => void this.#settle(orderMoney.keepRequest(this.orderId!, balance)),
    )}${orderReopen.payButton(this.orderId!, balance, reopened, this.settling, () => {
      this.refusal = null;
      this.paying = true;
    })}${orderReopen.billChangeButton(this.orderId!, balance, reopened, this.settling, (request) => void this.#settle(request))}`;
  }

  #clearMoney() {
    this.#closeCard();
    this.changedBalance = this.paying = false;
    this.#queries.release("getOrderMoney");
    this.balance = null;
  }

  #load() {
    return this.#queries
      .watch("getOrder", [this.orderId!], (detail) => {
        this.failure = null;
        const previous = this.detail?.row.status;
        this.detail = detail;
        this.#syncReread();
        const reopened = orderMoney.reopenedBill(detail);
        if (detail.row.kind !== "bill" || (detail.row.status !== "paid" && !reopened)) {
          this.#clearMoney();
          return;
        }
        if (reopened && previous !== "open") {
          this.#closeCard();
          this.changedBalance = false;
        }
        void this.#queries
          .watch("getOrderMoney", [detail.row.id], (balance) => {
            const retry = this.#unanswered.get(detail.row.id);
            const answered = !!retry && orderReopen.answered(retry, balance, reopened);
            if (answered) this.#unanswered.delete(detail.row.id);
            if (this.card && (balance.unansweredCopy || orderMoney.pendingRefund(balance)))
              this.#closeCard();
            else if (
              this.card &&
              !this.settling &&
              this.balance &&
              orderMoney.changed(orderMoney.target(this.balance), balance)
            ) {
              const lower = orderMoney.lowerRefund(this.balance, balance);
              const editing = !this.card.terminal && !this.#submissionId;
              if (lower && editing && this.#fields(balance).paymentId) {
                this.#limitNotice = this.#fields(balance).announcement;
                if (!this.card.typed) this.card = { ...this.card, amount: lower };
                else if (!this.#fields(balance).valid) this.attempted = true;
              } else {
                const tip = orderMoney.target(this.balance).kind === "keptTip";
                this.#balanceChanged(true, undefined, tip);
              }
            }
            const { orderNumber, counter, label } = detail.row;
            const name = balance.billName ?? (counter ? label || null : null);
            this.#bill = orderMoney.billLabel(name, balance.billNumber, orderNumber);
            this.balance = balance;
            if (answered && "change" in retry) this.#returnToBill(orderReopen.nextButton(retry));
            this.#syncReread();
            const request = this.permissionContinuation?.takeHandOver(ORDER_SETTLEMENT) as
              orderMoney.Settlement | orderReopen.BillChange | undefined;
            if (request?.id === detail.row.id) void this.#settle(request);
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
  }

  #syncReread(): void {
    const status = this.detail?.deliveries?.current?.status;
    if (status === "queued" || status === "sending" || orderMoney.waitingForDrawer(this.balance))
      this.#reread.start();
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
    if (id === null || this.downloadBusy.has(id) || divertToPhone()) return;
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
    formatRecentMinute(at, currentLocale(), { timeZone: this.detail?.timeZone });
  override render() {
    const detail = this.detail;
    const notice = this.#notice();
    const date = this.#date;
    const tookOff = !!detail?.takenOffByBox.length;
    return html`<wt-dialog
        class="details"
        description-subtitle
        ?form-width=${!detail}
        .open=${this.orderId !== null}
        heading=${t("orders.view")}
        .description=${detail && this.balance ? [...orderPlace(detail, this.#bill), detail.row.status === "open" && t("orders.detail.reopened"), date(detail.row.at)].filter(Boolean).join(" · ") : ""}
        .opener=${this.opener?.() ?? null}
      >
        <slot></slot>
        ${keptRead(
          notice,
          detail
            ? html`
                ${guestFacts(detail.guest, date)}
                ${
                  this.balance
                    ? html`<section class="payments">
                        ${orderMoney.corrections(detail, this.balance)}
                        ${orderMoney.history(this.balance)} ${this.#settlement(this.balance)}
                      </section>`
                    : orderMoney.corrections(detail, null)
                }
                <section ?hidden=${tookOff && detail.lines.length + detail.discounts.length === 0}>
                  <h3>${t("orders.detail.lines")}</h3>
                  <ul>
                    ${detail.lines.map((line) => html`<li>${itemLabel(line)} — ${money(line.total)}${differsFromListPrice(line) ? html` (${fill("orders.detail.was", { price: money(line.listUnitPrice!) })})` : nothing}${senderLabel(line)}${line.sent ? this.#nutrition(line.sentNutrition) : nothing}</li>`)}
                    ${detail.discounts.map((discount) => html`<li data-pending-discount>${fill("orders.detail.pending_discount", { name: discount.reasonName, amount: money(negateDecimal(decimal(discount.takes))) })}</li>`)}
                  </ul>
                </section>
                ${takenOffSections(detail.takenOffByBox, date)}
                <section
                  ?hidden=${tookOff && !detail.invoices.length && !detail.advanceInvoices?.length}
                >
                  <h3>${t("orders.detail.invoices")}</h3>
                  <ul>
                    ${invoiceLines(detail, date, this.canInspectInvoices)}
                    ${
                      detail.reissue
                        ? [...(detail.otherReissues ?? []), detail.reissue].map((pair) =>
                            reissueLine(pair, this.canInspectInvoices),
                          )
                        : nothing
                    }
                  </ul>
                </section>
                ${this.balance || (tookOff && detail.tenders.length + detail.payments.length === 0) ? nothing : orderMoney.orderPayments(detail, date)}
                ${
                  detail.party
                    ? html`<section>
                        <h3>${t("orders.detail.party")}</h3>
                        <p>
                          ${detail.party.name ?? t("orders.detail.unnamed_party")}${detail.party.tables.length ? html` · ${detail.party.tables.join(", ")}` : nothing}${detail.party.guestCount === null ? nothing : html` · ${fill("orders.detail.guests", { count: String(detail.party.guestCount) })}`}
                        </p>
                        <p>
                          ${fill("orders.detail.opened", { opened: date(detail.party.openedAt), by: detail.party.openedByCustomer ? t("customer_menu.online") : (detail.party.openedBy ?? t("orders.staff_unknown")) })}${detail.party.closedAt === null ? nothing : partyClosing(detail, date(detail.party.closedAt))}
                        </p>
                      </section>`
                    : nothing
                }
                ${
                  detail.departure
                    ? html`<section>
                        <h3>${t("orders.detail.departure")}</h3>
                        <p>
                          ${detail.departure.closedByBox ? [date(detail.departure.recordedAt), money(detail.departure.amount), t("orders.detail.closed_by_box")].join(" · ") : fill("orders.detail.departure_line", { date: date(detail.departure.recordedAt), reason: detail.departure.reason, recorder: detail.departure.recordedBy ?? t("orders.staff_unknown"), approver: detail.departure.authorizedBy ?? t("orders.staff_unknown"), amount: money(detail.departure.amount) })}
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
          .error=${this.unanswered && !this.settling ? t("orders.detail.unanswered") : this.card || this.paying || this.changedBalance === "refund" ? "" : (this.refusal ?? "")}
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
          ${detail ? this.#renderActions(detail) : nothing} ${this.#checkAgain()}
        </wt-form-actions> </wt-dialog
      >${
        this.changedBalance === "refund"
          ? orderMoney.changedRefund(this.refusal!, () => {
              this.changedBalance = false;
              this.refusal = null;
              this.#returnToBill();
            })
          : nothing
      }${this.card && this.balance ? this.#cardForm(this.balance) : nothing}${this.paying && this.balance ? payWindow(this.balance, this.#bill, !!this.settling, this.refusal, this.#pay) : nothing}${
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
