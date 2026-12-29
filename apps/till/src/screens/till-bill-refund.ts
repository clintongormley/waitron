import { payoutParts, rememberRefundDrawer } from "@waitron/ui";
import { refundSubmissions } from "../widgets/refund-payout.js";
import { refundedCard } from "../widgets/bill-refund-ways.js";
import { refusalForDisplay } from "../i18n/codes.js";
import type { PrintBillHost } from "./print-bill.js";
import { focusAfterRefundApproval, focusAfterRefundView } from "./bill-refund-focus.js";
import type { TableBillConflictsHost } from "./table-bill-conflicts.js";
import type { TillNavigation } from "../till-navigation.js";
import type { TenderRefundAcknowledgment } from "../api/tender-refund-types.js";
import type { TillDocumentDelivery } from "./till-document-delivery.js";
import { errorText } from "../widgets/counter-error-message.js";
import { leavingSheet } from "../widgets/leaving-sheet.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { unknownAfterRefusalBeforeRoute } from "../state/sale-refusals.js";
import { html, nothing, type LitElement } from "lit";
import { compareDecimal, decimal, isZeroDecimal, subtractDecimal, toScale } from "@waitron/shared";
import type { DeviceEquipment, StaffMember } from "../api/device-session-api.js";
import type { TillApi } from "../api/client.js";
import type {
  AdjustmentReason,
  BillBalance,
  BillPaymentView,
  BillRefundResult,
  TillSaleResult,
} from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import {
  mayHaveSaved,
  refusalOf,
  unansweredAfter,
  type RefundPress,
  type RefundAsk,
  type RefundSubmission,
  moneyPlus,
  issuedRefund,
  refundableOf,
  refundOffered,
} from "../state/bill-payment.js";
import {
  overpaidOf,
  owing,
  refundableOverpaid,
  refundNeedsApproval,
  refusedRight,
  type RefundRight,
} from "../state/bill-state.js";
import type { CounterError } from "../state/counter-error.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { otherBillRefused } from "../state/table-action-checks.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import type { BillRefunding, SettlementDocument } from "../state/till-app-types.js";
import { refundReceiptOffer } from "../widgets/bill-refund-delivery.js";
import { readInvoiceDeliveryOptions } from "./invoice-details-view.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";
import {
  deliverAfterRefund,
  keepPayers,
  readRefundAuthorizers,
  refundIn,
  refundMessage,
  refundNoticeOf,
  refundOnBill,
  refundApproval,
  refundParts,
  refundReceiptOf,
  repaidParts,
  refundReceiptRequest,
  rereadAfterRefusal,
  stillUnanswered,
  undeliveredDocument,
  type BillRefundOutcome,
} from "./refund-outcome.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { DeviceSheetSource } from "../widgets/pay-device-sheet.js";
import "../widgets/bill-refund-dialog.js";

function refundsApplied(payment: BillPaymentView, status: BillBalance["status"]): boolean {
  return (
    refundOffered(payment, status, { closed: true }) &&
    compareDecimal(decimal(refundableOf(payment).applied), decimal("0")) > 0
  );
}

export function liveRefundPayments(balance: BillBalance, waiting = false): BillPaymentView[] {
  if (!waiting && !isZeroDecimal(decimal(balance.reserved))) return [];
  const offers = balance.refundDestinations?.overpaid ?? [];
  const parts = offers.flatMap((offer) => payoutParts(balance.payments, offer));
  if (parts.length) return [...new Set(parts.map((part) => part.payment))];
  return balance.payments
    .filter(
      (payment) =>
        payment.hasTicket !== true &&
        (waiting
          ? payment.state === "received" &&
            compareDecimal(decimal(refundableOf(payment).applied), decimal("0")) > 0
          : refundsApplied(payment, balance.status)),
    )
    .sort(
      (a, b) =>
        Number(a.method === "card") - Number(b.method === "card") ||
        (b.receivedAt ?? b.createdAt).localeCompare(a.receivedAt ?? a.createdAt),
    );
}

export function liveRefundRefusal(balance: BillBalance) {
  const payments = balance.payments.filter((payment) => refundsApplied(payment, balance.status));
  return payments.length > 0 && payments.every(({ hasTicket }) => hasTicket === true)
    ? "bill_refund.excess_on_advance"
    : "bill_refund.no_eligible_payment";
}

/** What the bill is paid over, but never more than `most`. */
function excessUpTo(balance: BillBalance | null, most: string | undefined): string | null {
  const excess = refundableOverpaid(balance);
  if (excess === null || most === undefined) return excess;
  return compareDecimal(decimal(excess), decimal(most)) <= 0 ? excess : most;
}

export function refundSuggested(
  balance: BillBalance,
  payment: BillPaymentView,
  most?: string,
): string | null {
  const excess = excessUpTo(balance, most);
  if (excess === null) return null;
  const { applied } = refundableOf(payment);
  return compareDecimal(decimal(excess), decimal(applied)) < 0 ? excess : applied;
}

export async function readRefundBalance(
  api: TillApi,
  billId: string,
  limitMs = TABLE_REQUEST_LIMIT_MS,
): Promise<BillBalance | undefined> {
  const limit = limited(limitMs);
  const balance = await api
    .getBillBalance(billId, { signal: limit.signal })
    .catch(() => undefined)
    .finally(limit.done);
  return balance?.workingOrderId === billId ? balance : undefined;
}

export function billRefunding(
  id: number,
  order: PayingOrder & { id?: number },
  payment: BillPaymentView,
  suggested: string | null,
  live?: BillRefunding["live"],
  most?: string,
): BillRefunding {
  return {
    surface: order.surface,
    billId: order.billId,
    visit: order.visit,
    found: order.found,
    most,
    id,
    payId: order.id,
    live,
    payment,
    suggested,
    terminal: false,
    asked: null,
    refusal: null,
    busy: false,
    reasons: null,
    reasonsLoading: false,
  };
}

export function refundBalance(open: BillRefunding, paying: BillPaying | null): BillBalance | null {
  return open.live?.balance ?? (paying?.id === open.payId ? paying?.balance : null) ?? null;
}

export function directBillRefund(
  id: number,
  pay: BillPaying,
  order: PayingOrder,
  current: () => boolean,
  most?: string,
  sent?: RefundSubmission | null,
): BillRefunding | { error: CounterError } {
  const { balance, refusal } = pay;
  if (refusal?.code === "network") return { error: "bill_pay.unconfirmed" };
  if (refusal?.code === "unread" || balance === null)
    return { error: "bill_pay.balance_unavailable" };
  if (pay.busy || pay.taken?.pending !== undefined || !isZeroDecimal(decimal(balance.reserved)))
    return { error: { code: "order.payment_in_flight" } };
  if (refusal !== null) return { error: "sale.error" };
  if (balance.payments.some(({ refunds }) => refunds.some(({ state }) => state === "pending")))
    return { error: { code: "bill.refund_in_progress" } };
  if (refundableOverpaid(balance) === null) return { error: { code: "bill.not_overpaid" } };
  const payments = liveRefundPayments(balance);
  const source =
    refundedCard(payments, sent) ??
    balance.refundDestinations?.overpaid.find((offer) => offer.available && offer.paymentId)
      ?.paymentId;
  const payment = source === undefined ? payments[0] : payments.find((p) => p.id === source);
  if (payment === undefined) return { error: liveRefundRefusal(balance) };
  return billRefunding(
    id,
    order,
    payment,
    refundSuggested(balance, payment, most),
    { balance, current },
    most,
  );
}

export function chooseRefundPayment(
  now: BillRefunding | null,
  payment: BillPaymentView,
): BillRefunding | null {
  if (!now?.live || now.busy || now.terminal) return null;
  return {
    ...now,
    payment,
    suggested: now.live.cashReturned
      ? now.suggested
      : refundSuggested(now.live.balance, payment, now.most),
    asked: null,
    refusal: null,
  };
}

export function renderBillRefunding(view: {
  unanswered?: RefundAsk;
  inDoubt?: RefundSubmission;
  api: TillApi;
  open: BillRefunding;
  balance: BillBalance | null;
  recorded?: BillBalance | null;
  previous?: RefundNotice | null;
  billLabel: string | undefined;
  panelInset: number;
  takesCash: boolean;
  noDrawer: boolean;
  mayPrint: boolean;
  equipment: DeviceEquipment | null;
  deviceSheet: DeviceSheetSource;
  invoices: ReturnType<PrintBillHost["payInvoiceFacts"]>;
  permissions: readonly string[];
  approvers?: StaffMember[];
  approverError: ApproverRefusal | null;
  choose: (payment: BillPaymentView) => void;
  retryReasons: () => Promise<void>;
  ask: (event: Event) => void;
  close: () => void;
  approve: (event: Event) => void;
  cancelApproval: () => void;
}) {
  const { open, balance, billLabel } = view;
  const excess = excessUpTo(balance, open.most);
  const excessOnly = issuedRefund(balance);
  const offers = open.live?.balance.refundDestinations?.overpaid;
  const overpaid = open.live
    ? {
        payments: liveRefundPayments(open.live.balance),
        onBill: open.live.balance.payments,
        destinations: offers?.length ? offers : undefined,
        excess: excess ?? "0.00",
      }
    : excessOnly && excess !== null
      ? { payments: [open.payment], excess }
      : undefined;
  const bill = billLabel
    ? fill(
        t(open.surface === "table" ? "bill_refund.table_bill" : "bill_refund.named_counter_order"),
        {
          bill: billLabel,
        },
      )
    : t("bill_refund.counter_order");
  return html`<till-bill-refund-dialog
      .noticeApi=${view.api}
      .drawerApi=${view.api}
      .unanswered=${view.unanswered}
      .inDoubt=${view.inDoubt}
      .billId=${open.billId}
      .panelInset=${view.panelInset}
      .previous=${view.previous ?? null}
      .payment=${open.payment}
      .timeZone=${view.recorded?.timeZone ?? balance?.timeZone}
      .recordedPayments=${open.live?.balance.payments ?? view.recorded?.payments.filter((p) => p.id === open.payment.id)}
      .suggested=${overpaid?.destinations ? (open.live?.cashReturned ? open.suggested : excess) : (open.suggested ?? (overpaid && balance ? refundSuggested(balance, open.payment, open.most) : null))}
      .needsApproval=${{
        card: refundNeedsApproval(open.payment, false, view.permissions),
        cash: refundNeedsApproval(open.payment, true, view.permissions),
        tipInCash: refundNeedsApproval(open.payment, true, view.permissions, true),
      }}
      .overpaid=${overpaid && { ...overpaid, bill, excessOnly }}
      .takesCash=${view.takesCash}
      .noDrawer=${view.noDrawer}
      .receiptOffer=${refundReceiptOffer(view)}
      .devices=${view.deviceSheet.devices(overpaid ? 0 : view.panelInset)}
      @pay-equipment-pick=${view.deviceSheet.pick}
      @pay-equipment-sticker=${view.deviceSheet.sticker}
      @pay-equipment-nfc=${view.deviceSheet.askNfc}
      .terminal=${open.terminal}
      .refusal=${open.refusal}
      .busy=${open.busy}
      .reasons=${open.reasons}
      .reasonsLoading=${open.reasonsLoading}
      .reasonsFailure=${open.reasonsFailure}
      @bill-refund-payment=${(event: CustomEvent<BillPaymentView>) => view.choose(event.detail)}
      .retryReasons=${view.retryReasons}
      @bill-refund-continue=${view.ask}
      @bill-refund-close=${view.close}
    ></till-bill-refund-dialog>
    ${
      view.approvers === undefined
        ? null
        : html`<till-supervisor-override-dialog
            data-refund-approval
            .reason=${open.asked?.cashInstead || open.asked?.outside || refundParts(open, "approval").some(({ payment }) => payment.method === "booking_advance") ? t("refund_payout.pin") : undefined}
            .authorizers=${view.approvers}
            .error=${view.approverError}
            @override-confirm=${view.approve}
            @override-cancel=${(event: Event) => {
              event.stopPropagation();
              view.cancelApproval();
            }}
          ></till-supervisor-override-dialog>`
    }`;
}

export type RefundActions = Pick<
  PrintBillHost,
  | "api"
  | "operatorSession"
  | "activeTabId"
  | "orderVisit"
  | "permissions"
  | "mayPrintReceipt"
  | "payInvoiceFacts"
  | "partyBills"
  | "resend"
> &
  Pick<TableBillConflictsHost, "tableMenus" | "tables"> & { errorKey: CounterError | undefined };

export interface RefundHost {
  readonly element: LitElement;
  readonly navigation: TillNavigation;
  readonly documentDelivery: TillDocumentDelivery;
  readonly loadGeneration: number;
  billPaying: BillPaying | null;
  billRefunding: BillRefunding | null;
  billRefundAcknowledgment: TenderRefundAcknowledgment | null;
  refundApprovers: StaffMember[] | undefined;
  refundApproverError: ApproverRefusal | null;
  set billBalance(value: BillBalance);
  set refundedOn(value: BillRefundOutcome | undefined);
  label(open: BillRefunding): string | undefined;
  panelInset(open: BillRefunding): number;
  takesCash(): boolean;
  noDrawer(): boolean;
  equipment(): DeviceEquipment | null;
  readonly deviceSheet: DeviceSheetSource;
  hasLeftCounterOrder(id: string, session: number): boolean;
  openPay(order: PayingOrder | undefined, current: () => boolean): Promise<BillPaying | null>;
  openReceipt(open: BillPaying, saleId: string): void;
  billPayingNow(id: number): BillPaying | null;
  closeBillPaying(): void;
  holdingReload<T>(work: () => Promise<T>): Promise<T>;
  refundClosed(id: string, payId: number | undefined, left: BillBalance | null): Promise<void>;
  /** With `showDocument`, closing that document starts the sale. */
  newSaleAfterSettled(showDocument?: () => void): Promise<void>;
  showDocument(billId: string, ticket: TillSaleResult, document: SettlementDocument): void;
  say(message: string): object;
  unsay(said: object | undefined): void;
  refreshCounter(): void;
  rereadPayingOrder(open: PayingOrder, balance?: BillBalance): Promise<void>;
  rereadBillPaying(id: number, billId: string): Promise<BillBalance | undefined>;
}

export class BillRefunds {
  constructor(
    private readonly actions: RefundActions,
    readonly app: RefundHost,
  ) {}

  #openingBillRefund?: () => boolean;
  #billRefunds = 0;
  #completing?: BillRefunding;

  completing(billId: string | undefined): boolean {
    return this.#completing !== undefined && this.#completing.billId === billId;
  }
  /** The last refund sent that no result answered, which the same refund resends under its id. */
  #unansweredRefund: RefundSubmission | null = null;
  /** Counts sends: an earlier one answered late never changes {@link #unansweredRefund}. */
  #refundSends = 0;
  /** What a window over the payments list was sent from. It stays shown while the refund's outcome
   * is unknown: under a newer balance the next press would be another refund, with its own id. */
  #sentFrom: { id: number; key: string; balance: BillBalance | null } | null = null;

  #balanceOf(open: BillRefunding): BillBalance | null {
    return !open.live && this.#sentFrom?.id === open.id
      ? this.#sentFrom.balance
      : refundBalance(open, this.app.billPaying);
  }

  get unanswered() {
    return this.#unansweredRefund;
  }

  /** The unanswered request this window sent, or, from any window, the one sent outside Waitron for
   * this bill and payment, until the box refuses it: with another note it would be a second refund. */
  #unansweredFrom(open: BillRefunding): RefundAsk | undefined {
    const sent = this.#unansweredRefund;
    if (!sent?.unconfirmed) return undefined;
    const { key, request } = sent;
    if (!request.outside) return this.#sentFrom?.id === open.id ? request : undefined;
    if (this.#sentFrom?.key !== key) return undefined;
    const [billId, paymentId] = JSON.parse(key);
    const [again] = refundParts({ ...open, asked: request }, "send");
    return billId === open.billId && paymentId === again!.paymentId ? request : undefined;
  }

  #inDoubt(open: BillRefunding): RefundSubmission | undefined {
    const sent = this.#unansweredRefund;
    if (!sent?.unconfirmed || this.#sentFrom?.key !== sent.key) return undefined;
    const [billId, paymentId] = JSON.parse(sent.key);
    const whole = open.live?.balance.refundDestinations?.overpaid.length;
    return billId === open.billId && (whole || paymentId === open.payment.id) ? sent : undefined;
  }

  renderAcknowledgment() {
    return this.app.billRefundAcknowledgment === null
      ? nothing
      : html`
          <till-refund-acknowledgment
            slot="refund-acknowledgment"
            fromPay
            .acknowledgment=${this.app.billRefundAcknowledgment}
            .error=${this.actions.errorKey === undefined ? "" : errorText(this.actions.errorKey, this.actions.tableMenus, this.actions.tables)}
            .busy=${this.app.documentDelivery.view.refundPrintBusy}
            .canPrint=${this.actions.mayPrintReceipt}
            @reprint=${(event: Event) => {
              event.stopPropagation();
              const id = this.app.billRefundAcknowledgment?.refund.id;
              if (id !== undefined) void this.app.documentDelivery.sendRefundReprint(id);
            }}
            @back-to-find-bill=${() =>
              this.app.navigation.backFromPayChild("refund-acknowledgment", () => {
                void this.closeBillRefundAcknowledgment(true);
              })}
          ></till-refund-acknowledgment>
        `;
  }
  renderBillRefunding(): ReturnType<typeof leavingSheet> {
    const open = this.app.billRefunding;
    if (open === null || open.live?.current() === false) return leavingSheet(nothing);
    const pending = this.#unansweredRefund;
    const balance = this.#balanceOf(open);
    const latest = balance?.payments.find((p) => p.id === open.payment.id);
    // A replay must send the original amounts even if the live list now shows that very refund.
    const replay =
      pending && latest?.refunds.some((r) => r.submissionId === pending.request.submissionId);
    const payment = latest && !open.live && !replay && !open.terminal ? latest : open.payment;
    return leavingSheet(
      renderBillRefunding({
        unanswered: this.#unansweredFrom(open),
        inDoubt: this.#inDoubt(open),
        api: this.actions.api,
        open: { ...open, payment },
        balance,
        recorded: refundBalance(open, this.app.billPaying),
        previous:
          open.live?.cashReturned && !open.busy
            ? {
                method: "cash",
                state: "completed",
                terminal: false,
                amount: open.live.cashReturned,
              }
            : this.app.billPaying?.balance?.cancelled
              ? this.app.billPaying.refunded
              : null,
        billLabel: this.app.label(open),
        panelInset: this.app.panelInset(open),
        takesCash: this.app.takesCash(),
        noDrawer: this.app.noDrawer(),
        mayPrint: this.actions.mayPrintReceipt,
        equipment: this.app.equipment(),
        deviceSheet: this.app.deviceSheet,
        invoices: this.actions.payInvoiceFacts(),
        permissions: this.actions.permissions,
        approvers: this.app.refundApprovers,
        approverError: this.app.refundApproverError,
        choose: (payment) => {
          this.app.billRefunding =
            chooseRefundPayment(this.#billRefundingNow(open.id), payment) ?? this.app.billRefunding;
        },
        retryReasons: () => this.#loadBillRefundReasons(open.id),
        ask: (event) => void this.#onRefundContinue(event, payment),
        close: () =>
          void this.app.navigation.backFromPayChild("refund", () => this.closeBillRefunding(true)),
        approve: (event) => void this.#onRefundApproverConfirm(event),
        cancelApproval: () => this.app.navigation.dismissRefundApproval(),
      }),
    );
  }

  /** Over a payments list already open on the bill, the window of the one payment left in it, unless
   * staff already opened a window from the list. */
  async refundCancelled(suggested: string, order: PayingOrder): Promise<number | undefined> {
    const open = this.app.billPaying?.billId === order.billId ? this.app.billPaying : null;
    if (open?.openingRefund) this.app.closeBillPaying();
    else if (open?.balance) {
      const { payments, status } = open.balance;
      const offered = payments.filter((payment) => refundOffered(payment, status));
      if (offered.length === 1 && this.app.billRefunding === null)
        this.#refundPayment(open, offered[0]!, overpaidOf(open.balance));
      return open.id;
    }
    await this.openRefund(suggested, order, { perPayment: true });
    return this.app.billPaying?.id;
  }

  /** `stillCurrent`, when given, replaces the check that `order` is still the bill on screen; `most`
   * is the most the window offers back, however much more the bill is paid over when it opens. */
  async openRefund(
    excess: string | null,
    order?: PayingOrder,
    {
      finish,
      perPayment,
      stillCurrent,
      most,
    }: { finish?: true; perPayment?: true; stillCurrent?: () => boolean; most?: string } = {},
  ): Promise<true | void> {
    const session = this.actions.operatorSession;
    const generation = this.app.loadGeneration;
    const api = this.actions.api;
    const current = () =>
      this.app.element.isConnected &&
      this.actions.api === api &&
      session === this.actions.operatorSession &&
      (stillCurrent !== undefined
        ? stillCurrent()
        : order?.surface === "counter"
          ? !this.app.hasLeftCounterOrder(order.billId, session) &&
            generation === this.app.loadGeneration
          : order?.billId === this.actions.activeTabId && order?.visit === this.actions.orderVisit);
    const open = await this.app.openPay(order, current);
    const now = open === null ? null : this.app.billPayingNow(open.id);
    if (now === null) {
      if (finish && current()) this.actions.errorKey = "bill_pay.balance_unavailable";
      return;
    }
    if (order !== undefined && !current()) return this.app.closeBillPaying();
    if (excess === null) {
      this.app.navigation.openPay(now.billId, now.surface, "payments");
      this.app.billPaying = { ...now, openingRefund: undefined, paymentsOnly: true };
      return;
    }
    const { balance } = now;
    if (order !== undefined && !perPayment && balance?.cancelled !== true) {
      const sent = stillUnanswered(this.#unansweredRefund, balance);
      const direct = directBillRefund(++this.#billRefunds, now, order, current, most, sent);
      this.app.billPaying = null;
      this.app.refundedOn = undefined;
      if ("error" in direct) {
        this.actions.errorKey = direct.error;
        return;
      }
      this.app.navigation.openPay(direct.billId, direct.surface, "refund");
      this.app.billRefunding = finish ? { ...direct, fromFinish: true } : direct;
      void this.#loadBillRefundReasons(direct.id);
      void this.#loadDeliveryOptions(direct.id);
      return true;
    }
    if (balance === null || now.refusal !== null || this.app.billRefunding !== null) {
      if (this.app.billRefunding !== null) return;
      this.app.navigation.openPay(now.billId, now.surface);
      this.app.billPaying = { ...now, openingRefund: undefined };
      return;
    }
    const offered = balance.payments.filter((payment) => refundOffered(payment, balance.status));
    if (offered.length === 1) this.#refundPayment(now, offered[0]!, excess, true);
    else if (balance.cancelled === true) {
      this.app.navigation.openPay(now.billId, now.surface, "payments");
      this.app.billPaying = { ...now, openingRefund: undefined, paymentsOnly: true };
    } else {
      this.app.navigation.openPay(now.billId, now.surface);
      this.app.billPaying = { ...now, openingRefund: undefined, refundExcess: true };
    }
  }

  async openBillRefundAcknowledgment(open: BillPaying, refundId: string): Promise<void> {
    if (open.busy || this.#openingBillRefund?.()) return;
    const operation = (this.#openingBillRefund = this.app.navigation.payVisitGuard());
    const api = this.actions.api;
    const session = this.actions.operatorSession;
    const current = () =>
      this.app.element.isConnected &&
      this.actions.api === api &&
      this.actions.operatorSession === session &&
      this.app.billPayingNow(open.id) !== null &&
      this.#openingBillRefund === operation;
    this.actions.errorKey = undefined;
    try {
      const acknowledgment = await api.getTenderRefundAcknowledgment(refundId);
      if (!current() || !operation()) return;
      if (
        !refundOnBill(open, acknowledgment) ||
        acknowledgment.refund.id !== refundId ||
        acknowledgment.refund.state !== "completed"
      )
        throw new Error("Unexpected refund acknowledgment");
      if (
        this.app.element.shadowRoot!.querySelector("till-bill-pay-dialog")
          ?.canTrackRefundAcknowledgment
      )
        this.app.navigation.enterPayChild("refund-acknowledgment");
      this.app.billRefundAcknowledgment = acknowledgment;
      await this.app.element.updateComplete;
      if (current())
        this.app.element.shadowRoot!.querySelector("till-refund-acknowledgment")?.focusBack();
    } catch {
      if (!current() || !operation()) return;
      const paying = this.app.billPayingNow(open.id)!;
      this.app.billPaying = {
        ...paying,
        refusal: { code: "refund_ack.load_failed", text: t("refund_ack.load_failed") },
      };
    } finally {
      if (this.#openingBillRefund === operation) this.#openingBillRefund = undefined;
    }
  }

  async closeBillRefundAcknowledgment(back = false): Promise<void> {
    const refundId = this.app.billRefundAcknowledgment?.refund.id;
    this.#openingBillRefund = undefined;
    if (refundId === undefined) return;
    this.app.billRefundAcknowledgment = null;
    this.app.documentDelivery.resetRefundPrint();
    this.actions.errorKey = undefined;
    if (!back) {
      this.app.navigation.retirePayChild("refund-acknowledgment");
      return;
    }
    await focusAfterRefundView(this.app.element, "refund-ack", refundId);
  }

  onBillRefund(event: Event): void {
    const { paymentId } = (event as CustomEvent<{ paymentId: string }>).detail;
    const open = this.app.billPaying!;
    if (open.balance?.cancelled) this.app.billPaying = { ...open, refunded: null };
    this.#refundPayment(
      open,
      open.balance!.payments.find((row) => row.id === paymentId)!,
      open.refundExcess ? overpaidOf(open.balance) : null,
    );
  }

  #refundPayment(
    open: BillPaying,
    payment: BillPaymentView,
    suggested: string | null,
    openPayFirst = false,
  ): void {
    const saleId = refundReceiptOf(open, payment);
    if (saleId !== undefined) {
      this.app.openReceipt(open, saleId);
      return;
    }
    if (openPayFirst) this.app.navigation.openPay(open.billId, open.surface);
    this.#openBillRefunding(open, payment, suggested);
  }

  #openBillRefunding(open: BillPaying, payment: BillPaymentView, suggested: string | null): void {
    this.app.navigation.enterPayChild("refund");
    this.app.billRefunding = billRefunding(++this.#billRefunds, open, payment, suggested);
    void this.#loadBillRefundReasons(this.app.billRefunding.id);
    void this.#loadDeliveryOptions(this.app.billRefunding.id);
  }

  async #loadBillRefundReasons(id: number): Promise<void> {
    const open = this.#billRefundingNow(id);
    if (open === null || open.reasonsLoading) return;
    const api = this.actions.api;
    this.app.billRefunding = { ...open, reasonsLoading: true };
    let reasons: AdjustmentReason[] | null = null;
    let reasonsFailure: FailedReadView | undefined;
    try {
      reasons = await api.listAdjustmentReasons();
    } catch (error) {
      reasonsFailure = failedTillRead(error, "adjust.reasons_error");
    }
    const now = this.#billRefundingNow(id);
    if (now !== null && this.app.element.isConnected && this.actions.api === api)
      this.app.billRefunding = { ...now, reasons, reasonsLoading: false, reasonsFailure };
  }

  async #loadDeliveryOptions(id: number): Promise<void> {
    const open = this.app.billRefunding!;
    const balance = refundBalance(open, this.app.billPaying);
    this.#unansweredRefund = stillUnanswered(this.#unansweredRefund, balance);
    if (!balance || balance.cancelled || !owing(balance)) return;
    // Only bills with a booking payment still issue the bill's document at Refund.
    if (
      !balance.payments.some(
        ({ method, state }) => method === "booking_advance" && state === "received",
      )
    )
      return;
    const api = this.actions.api;
    const read = () => readInvoiceDeliveryOptions(api, open.billId);
    const deliveryOptions = (await read()) ?? (this.#billRefundingNow(id) && (await read()));
    const now = this.#billRefundingNow(id);
    if (now && deliveryOptions && this.actions.api === api)
      this.app.billRefunding = { ...now, deliveryOptions };
  }

  #billRefundingNow(id: number): BillRefunding | null {
    const open = this.app.billRefunding;
    return open?.id === id && open.live?.current() !== false ? open : null;
  }

  closeBillRefunding(back = false, saved = false): void {
    const open = this.app.billRefunding;
    this.app.billRefunding = null;
    this.closeRefundApprovers();
    const hidden = open?.payId !== undefined && !!this.app.billPayingNow(open.payId)?.openingRefund;
    if (open && !saved) {
      if (hidden) this.app.closeBillPaying();
      else if (this.app.billPaying?.balance?.cancelled)
        this.app.billPaying = { ...this.app.billPaying, refunded: null };
      void this.app.refundClosed(open.billId, open.payId, null);
    }
    if (back && open) {
      const direct = open.live || hidden ? open.surface : undefined;
      void focusAfterRefundView(this.app.element, "refund", open.payment.id, direct);
    }
  }

  closeRefundApprovers(back = false): void {
    this.app.refundApprovers = undefined;
    this.app.refundApproverError = null;
    if (back) void focusAfterRefundApproval(this.app.element);
  }

  /** A separate-terminal refund needs confirmation that staff already made it there. */
  async #onRefundContinue(event: Event, payment: BillPaymentView): Promise<void> {
    const { receipt: chosen, ...asked } = (event as CustomEvent<RefundPress>).detail;
    const open = this.app.billRefunding;
    if (open === null || open.busy || open.live?.current() === false) return;
    const receipt = asked.manualConfirmed ? open.receipt : chosen;
    const toCard = !asked.cashInstead && !asked.outside;
    if (open.payment.entry === "manual" && toCard && asked.manualConfirmed !== true) {
      const shown = { ...open, payment };
      this.app.billRefunding = { ...shown, asked, receipt, terminal: true, refusal: null };
      return;
    }
    const sending: BillRefunding = { ...open, asked, receipt, refusal: null, busy: true };
    this.app.billRefunding = sending;
    const needed = refundApproval(sending, this.actions.permissions);
    if (needed !== undefined) await this.#askRefundApprover(open.id, needed);
    else await this.#sendRefund(sending);
  }

  async #askRefundApprover(id: number, permission: RefundRight | undefined): Promise<void> {
    const approvers = await readRefundAuthorizers(this.actions.api, permission);
    const now = this.#billRefundingNow(id);
    if (now === null) return;
    this.app.billRefunding = {
      ...now,
      busy: false,
      refusal: approvers ? now.refusal : { code: "approvers" },
    };
    if (!approvers) return;
    this.app.navigation.enterPayChild("refund-approval");
    this.app.refundApproverError = null;
    this.app.refundApprovers = approvers;
  }

  /** The approver's PIN leaves in the request and is never kept. */
  async #onRefundApproverConfirm(event: Event): Promise<void> {
    event.stopPropagation();
    const override = (event as CustomEvent<{ personId: string; pin: string }>).detail;
    const open = this.app.billRefunding;
    if (open === null || open.busy || open.live?.current() === false) return;
    this.app.refundApproverError = null;
    this.app.billRefunding = { ...open, refusal: null, busy: true };
    await this.#sendRefund(open, { personId: override.personId, pin: override.pin });
  }

  async #sendRefund(
    open: BillRefunding,
    override?: { personId: string; pin: string },
  ): Promise<void> {
    const parts = refundParts(open, "send");
    let returned = open.live?.cashReturned ?? "0.00";
    await this.app.holdingReload(async () => {
      for (const { part, submission } of refundSubmissions(
        open.billId,
        parts,
        (p) => p.request,
        this.#unansweredRefund,
      )) {
        if (!this.#billRefundingNow(open.id)) return;
        const result = await this.#sendPart(open, submission, part.paymentId, override);
        const now = this.#billRefundingNow(open.id);
        if (!result || !now) return;
        if (result.refund.state !== "completed" || parts.length === 1) {
          if (part.request.drawer && result.refund.state === "completed")
            rememberRefundDrawer(part.request.drawer);
          // Switching bills before delivery answers would hide an unprinted corrected receipt.
          this.#completing = open;
          try {
            await this.#onRefunded(open, now, result, returned, part.request.split);
          } finally {
            if (this.#completing === open) {
              this.#completing = undefined;
              this.app.element.requestUpdate();
            }
          }
          return;
        }
        returned = moneyPlus(returned, result.refund.appliedAmount);
        const remaining = toScale(
          subtractDecimal(decimal(now.asked!.appliedAmount), decimal(result.refund.appliedAmount)),
          2,
        );
        this.app.billRefunding = {
          ...now,
          payment: parts[1]!.payment,
          suggested: remaining,
          asked: { ...parts[1]!.request, appliedAmount: remaining },
          live: {
            ...now.live!,
            balance: result.balance,
            cashReturned: returned,
            repaid: [
              ...(now.live!.repaid ?? []),
              { payment: part.payment, amount: result.refund.appliedAmount },
            ],
          },
        };
      }
    });
  }

  async #sendPart(
    open: BillRefunding,
    keyed: RefundSubmission,
    paymentId: string,
    override?: { personId: string; pin: string },
  ) {
    const previous = this.#unansweredRefund;
    // Some refusals come before the server looks the submission id up, so a refusal does not end the
    // doubt over an earlier send of this refund that may have been saved.
    const submission: RefundSubmission =
      previous?.unconfirmed === true && previous.key === keyed.key
        ? { ...keyed, unconfirmed: true }
        : keyed;
    const turn = ++this.#refundSends;
    const prior = this.#balanceOf(open);
    this.#sentFrom = { id: open.id, key: submission.key, balance: prior };
    const session = this.actions.operatorSession;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let noAnswer = false;
    const settle = (error?: unknown): boolean => {
      const unanswered = unansweredAfter(submission, error, noAnswer);
      if (turn === this.#refundSends) this.#unansweredRefund = unanswered;
      return unanswered?.unconfirmed === true;
    };
    try {
      const result = await this.actions.resend(
        (signal) =>
          this.actions.api.refundBillPayment(
            open.billId,
            paymentId,
            {
              ...submission.request,
              ...refundReceiptRequest(open),
              ...(override && { override }),
            },
            { signal },
          ),
        limit.signal,
        () => session === this.actions.operatorSession,
        () => {
          noAnswer = true;
        },
      );
      settle();
      return { ...result, balance: keepPayers(result.balance, prior) };
    } catch (error) {
      const unconfirmed = settle(error);
      let lost: { read: BillBalance | undefined } | undefined;
      const inDoubt = noAnswer || unconfirmed;
      if (inDoubt && this.#billRefundingNow(open.id))
        lost = { read: await readRefundBalance(this.actions.api, open.billId, READ_LIMIT_MS) };
      else if (inDoubt) this.app.element.requestUpdate();
      else if (turn === this.#refundSends) this.#sentFrom = null;
      const made = refundIn(lost?.read, submission.request.submissionId);
      if (made) {
        settle();
        return made;
      }
      if (
        override === undefined &&
        (error as { code?: string }).code === "authorization.not_permitted" &&
        this.#billRefundingNow(open.id) !== null
      )
        await this.#askRefundApprover(open.id, refusedRight(error));
      else
        await this.#onRefundRefused(
          open,
          error,
          (lost?.read ? unknownAfterRefusalBeforeRoute : mayHaveSaved)(error, unconfirmed),
          override?.personId,
          lost,
        );
    } finally {
      limit.done();
    }
  }

  async #onRefunded(
    open: BillRefunding,
    now: BillRefunding,
    result: BillRefundResult,
    returned: string,
    split?: true,
  ): Promise<void> {
    if (open.fromFinish && result.refund.state === "failed") {
      this.closeRefundApprovers();
      this.app.navigation.retirePayChild("refund-approval");
      const text = refundedText(refundNoticeOf(open, result));
      const live = now.live && { ...now.live, balance: result.balance };
      this.app.billRefunding = { ...now, live, refusal: { code: "failed", text }, busy: false };
      return;
    }
    const session = this.actions.operatorSession;
    await this.app.element.shadowRoot!.querySelector("till-bill-refund-dialog")!.closeSaved();
    this.closeBillRefunding(false, true);
    this.app.navigation.retirePayChild("refund");
    if (this.actions.activeTabId === open.billId) this.app.billBalance = result.balance;
    const paying = open.payId === undefined ? null : this.app.billPayingNow(open.payId);
    const prior = this.#balanceOf(open);
    const delivered = deliverAfterRefund(open, prior, result, this.app, this.actions);
    const refunded = refundNoticeOf(open, result, prior);
    if (split) refunded.amount = open.asked!.appliedAmount;
    if (refunded.method === "cash" && returned !== "0.00" && refunded.state === "completed")
      refunded.amount = moneyPlus(returned, refunded.amount);
    if (refunded.state === "completed")
      refunded.repaid = [...(open.live?.repaid ?? []), ...repaidParts(open)];
    const did = refundedText(refunded);
    const unsent = () => undeliveredDocument(open, prior, delivered, did, this.app, this.actions);
    const current = open.live?.current ?? paying?.openingRefund;
    if (paying !== null && !paying.openingRefund)
      this.app.billPaying = { ...paying, balance: result.balance, taken: null, refunded };
    else if (current !== undefined) {
      if (paying !== null) this.app.closeBillPaying();
      this.app.refundedOn = { notice: refunded, current };
    }
    if (open.surface === "counter" && result.balance.status === "settled") {
      if (paying?.paymentsOnly) {
        this.app.navigation.retireCounterPayments();
        this.app.closeBillPaying();
      }
      const { show, why } = await unsent();
      const sale = this.app.hasLeftCounterOrder(open.billId, open.visit)
        ? show?.()
        : this.app.newSaleAfterSettled(show && (() => show(true)));
      const message = !show && refundMessage(open, did, why);
      if (message && session === this.actions.operatorSession) this.app.say(message);
      return sale;
    }
    if (open.live && open.surface === "counter") return this.app.refreshCounter();
    await this.app.rereadPayingOrder(open, result.balance);
    if (session !== this.actions.operatorSession) return;
    const listClosed =
      paying !== null && !paying.openingRefund && this.app.billPayingNow(paying.id) === null;
    const balance = listClosed ? null : result.balance;
    const refresh = this.app.refundClosed(open.billId, open.payId, balance);
    const said = listClosed ? this.app.say(did) : undefined;
    const { show, why, moved } = await unsent();
    if (show) this.app.unsay(said);
    if (show) return show();
    await refresh;
    if (session !== this.actions.operatorSession || !why) return;
    this.app.say(listClosed || moved ? [did, why].join(" ") : why);
  }

  async #onRefundRefused(
    open: BillRefunding,
    error: unknown,
    outcomeUnknown = false,
    approverId?: string,
    lost?: { read: BillBalance | undefined },
  ): Promise<void> {
    const now = this.#billRefundingNow(open.id);
    if (now === null) return;
    const refusal = outcomeUnknown ? { code: "network" } : refusalOf(error);
    const wrongApprover = approverId !== undefined && APPROVER_REFUSALS.has(refusal.code);
    const unknown = lost && (!lost.read || wrongApprover || refusal.code === "network");
    if (!unknown) this.#sentFrom = null;
    if (wrongApprover) {
      this.app.refundApproverError = approverRefusal(error, approverId);
      this.app.billRefunding = { ...now, busy: false };
    } else {
      this.closeRefundApprovers();
      this.app.navigation.retirePayChild("refund-approval");
      const code = refusalForDisplay(refusal.code, approverId !== undefined);
      const billLabel = otherBillRefused(error, open.billId, this.actions.partyBills);
      this.app.billRefunding = { ...now, refusal: { ...refusal, code, billLabel }, busy: false };
    }
    const shown = this.app.billRefunding;
    const read = () => readRefundBalance(this.actions.api, open.billId);
    const balance = await rereadAfterRefusal(open, lost, read, this.app);
    const latest = this.#billRefundingNow(open.id);
    if (!unknown && latest?.live && balance?.workingOrderId === open.billId)
      this.app.billRefunding = { ...latest, live: { ...latest.live, balance } };
    const payment = balance?.payments.find(({ id }) => id === open.payment.id);
    const settled = refusal.code !== "network" && !now.terminal && !now.live;
    if (payment && settled && latest && latest === shown)
      this.app.billRefunding = { ...latest, payment };
    if (latest?.live && open.surface === "counter") return this.app.refreshCounter();
    await this.app.rereadPayingOrder(open, balance);
  }
}
