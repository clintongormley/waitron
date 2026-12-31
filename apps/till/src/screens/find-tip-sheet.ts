import {
  maybeRefunded,
  openingWay,
  refundChoices,
  sentNote,
  waysWithoutDrawer,
} from "../widgets/bill-refund-ways.js";
import {
  RefundDrawer,
  missingRefundRight,
  leftToRefund,
  refundAmount,
  refundAmountInvalid,
  refundSubmissions,
  refundText,
} from "../widgets/refund-payout.js";
import { overpaidActions } from "./bill-money-notice.js";
import { codeMessage } from "../i18n/codes.js";
import {
  EMPTY_REQUIRED,
  formMessage,
  outsideNote,
  payerAmounts,
  payoutParts,
  keepableOverpaid,
  refundableOverpaid,
  refundFooter,
  refundWayStyles,
  rememberRefundDrawer,
  submitOnEnter,
  terminalNotice,
  uncountedCash,
} from "@waitron/ui";
import { pressIfEnabled } from "../state/pad-keys.js";
import { amountEntry, AmountFeedback } from "../widgets/till-amount-entry.js";
import { UPRIGHT_PHONE } from "../widgets/chooser-styles.js";
import type { DialogKeysFit } from "../widgets/compact-keys.js";
import { css, html, nothing, type TemplateResult } from "lit";
import {
  calendarDateKey,
  formatBusinessDate,
  formatMoney,
  decimal,
  isZeroDecimal,
  subtractDecimal,
} from "@waitron/shared";
import type { TransactionRow } from "../api/find-bill-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillBalance, RefundDestination } from "../api/payments-api.js";
import { refundMethodAllowed } from "../state/tender-refund.js";
import type { FailedReadView } from "../state/first-read.js";
import { refundActions } from "./bill-money-notice.js";
import {
  billPayBalance,
  paymentHistory,
  waitingForSumUp,
  waitingLabel,
} from "../widgets/bill-payments-list.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { remainingTip, tipTitle } from "./find-bill-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-form-actions.js";

import type { LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import {
  cashForPayers,
  refundedHeading,
  refundedLines,
  refundResult,
  resultTitle,
  sumOf,
  type GivenBack,
  type RefundEnding,
} from "../widgets/give-back-result.js";
import {
  checkRefusalText,
  signInEnded,
  holdingReload,
  lostStep,
  refusalWords,
  terminalStep,
} from "../widgets/give-back-steps.js";
import { keepBillTip } from "../state/keep-bill-tip.js";
import type { RefundSubmission } from "../state/bill-payment.js";
import { refusalOf, refusedBeforeRoute, unansweredAfter } from "../state/bill-payment.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { refundNeed, refusedRight, type RefundRight } from "../state/bill-state.js";
import { readRefundAuthorizers } from "./refund-outcome.js";
import {
  approverRefusal,
  type OverrideConfirmDetail,
  type ApproverRefusal,
} from "../widgets/supervisor-override-dialog.js";
import { ignoreEarlyPress } from "../widgets/reason-steps.js";
import "@waitron/ui/src/components/wt-switch.js";

type TipPayout = {
  overpaid: boolean;
  right?: RefundRight;
  paymentId: string;
  amount: string;
  /** Whose money it is, kept when one request covers several payments. */
  from: ReturnType<typeof payoutParts<BillBalance["payments"][number]>>;
  cashInstead: boolean;
  manual: boolean;
  cash: boolean;
  outside: boolean;
};

function payouts(
  row: TransactionRow,
  balance: BillBalance,
  offer: RefundDestination,
  amount: string,
  fromDrawer: boolean,
): TipPayout[] {
  const cash = offer.method === "cash";
  const overpaid = row.type === "overpaid";
  const outside = offer.method === "outside_waitron";
  // The order the box divides one request in.
  const order = fromDrawer || outside ? "as-offered" : "cash-first";
  return payoutParts(balance.payments, offer, amount, order).map(({ payment, amount }) => ({
    cash,
    outside,
    overpaid,
    right: refundNeed(payment, cash, !overpaid, outside),
    paymentId: payment.id,
    amount,
    from: [{ payment, amount }],
    cashInstead: cash && payment.method === "card",
    manual: offer.method === "card" && payment.entry === "manual",
  }));
}

export class TipRefund {
  busy = false;
  approval?: { people: StaffMember[]; error?: ApproverRefusal };
  terminal?: { confirmed: boolean; attempted: boolean };
  #parts: TipPayout[] = [];
  #given: (GivenBack & Pick<TipPayout, "from"> & { replayed: boolean })[] = [];
  readonly drawer: RefundDrawer;
  choice?: RefundDestination;
  choose(offer?: RefundDestination) {
    if (!this.choice && offer) {
      void this.drawer.load(this.api);
    }
    this.choice = offer;
    if (!offer) {
      this.typed = null;
      this.#note = "";
      this.feedback.reset();
    }
    this.host.requestUpdate();
  }
  /** Null until the first key: till then the field holds the whole amount and the keypad replaces it. */
  typed: string | null = null;
  #note = "";
  /** This bill's refund of the same money that no answer has come back for. */
  inDoubt(overpaid: boolean) {
    const sent = this.retry.submission;
    const own = sent?.unconfirmed && JSON.parse(sent.key)[0] === this.bill;
    return own && !!sent.request.overpaid === overpaid ? sent : undefined;
  }
  /** One sent outside Waitron keeps its note as sent: a changed one would make a second refund. */
  unanswered(overpaid: boolean) {
    const own = this.inDoubt(overpaid)?.request;
    return own?.outside ? own : undefined;
  }
  note({ overpaid }: { overpaid: boolean }) {
    return (this.unanswered(overpaid) ?? { outsideNote: this.#note }).outsideNote ?? "";
  }
  noteField(overpaid: boolean) {
    return outsideNote({
      locale: currentLocale(),
      value: this.note({ overpaid }),
      busy: this.busy || !!this.unanswered(overpaid),
      change: (value) => {
        this.#note = value;
        this.host.requestUpdate();
      },
    });
  }
  readonly feedback: AmountFeedback;
  type(amount: string) {
    if (this.busy) return;
    this.typed = amount;
    this.host.requestUpdate();
  }
  get button() {
    return this.host.renderRoot.querySelector<HTMLElement>("[data-refund-continue]");
  }
  #pending?: { submission: RefundSubmission; sumUp: boolean };
  #finish(refusal?: string, returned?: string) {
    return this.refresh(refusal, this.#result(!!this.#pending, returned));
  }
  #result(waiting = false, returned?: string): RefundEnding {
    const title = resultTitle({
      back: this.#given.length > 0,
      waiting,
      left: this.#parts.length > 0,
    });
    const cash = (replayed: boolean) => {
      const parts = this.#given.filter((p) => p.way === "cash" && p.replayed === replayed);
      return parts.length
        ? cashForPayers(
            parts.flatMap(({ from }) => from),
            replayed,
          )
        : [];
    };
    const outside = payerAmounts(
      this.#given.flatMap(({ way, from }) => (way === "outside_waitron" ? from : [])),
      currentLocale(),
    );
    return {
      ...title,
      heading: waiting
        ? fill(t("give_back.waiting_amount"), {
            amount: formatMoney(this.#parts[0]!.amount, currentLocale()),
          })
        : refundedHeading(this.#given, false, returned),
      now: [...cash(false), ...cash(true)],
      details: waiting
        ? [
            ...refundedLines(this.#given),
            this.#pending?.sumUp
              ? waitingLabel()
              : fill(t("give_back.pending"), {
                  amount: formatMoney(this.#parts[0]!.amount, currentLocale()),
                }),
          ]
        : [outside ? html`<p>${outside}</p>` : nothing],
    };
  }
  constructor(
    private host: LitElement,
    private api: TillApi,
    private permissions: string[],
    private retry: { submission: RefundSubmission | null },
    private bill: string,
    private signal: AbortSignal,
    private refresh: (
      refusal?: string,
      ending?: RefundEnding,
      pending?: BillBalance,
    ) => Promise<void>,
    private ownDrawer: () => boolean,
    public refusal?: string,
    public ending?: RefundEnding,
  ) {
    this.drawer = new RefundDrawer(host);
    this.feedback = new AmountFeedback(host);
    signal.addEventListener("abort", () => void this.drawer.load(), { once: true });
  }
  notice(): import("lit/directive.js").DirectiveResult {
    return terminalNotice(
      this.api,
      this.bill,
      currentLocale(),
      this.terminal ? this.#parts[0]?.amount : undefined,
    );
  }
  get canKeep() {
    return this.permissions.includes("payment.take");
  }
  get keeping() {
    return this.busy && !this.#parts.length;
  }
  async keep(overpaid: string) {
    if (this.busy || this.signal.aborted || !this.canKeep) return;
    this.#parts = [];
    this.refusal = undefined;
    this.busy = true;
    this.host.requestUpdate();
    try {
      const result = await keepBillTip(this.host, this.api, this.bill, overpaid);
      if ("message" in result) {
        if (this.signal.aborted || signInEnded(this.host, result.code)) return;
        if (result.unanswered) this.readFailed(result.message);
        else await this.refresh(result.message);
        return;
      }
    } finally {
      this.busy = false;
      this.host.requestUpdate();
    }
    if (!this.signal.aborted) await this.refresh();
  }
  start(parts: TipPayout[]) {
    if (this.busy) return;
    this.feedback.press();
    if (!parts.length) return this.feedback.refuse(this.host.renderRoot);
    if (parts[0]!.cash && !this.drawer.valid(this.api)) return;
    this.#parts = parts;
    this.ending = undefined;
    this.refusal = undefined;
    this.#next();
  }
  #next() {
    if (this.#parts[0]?.manual) {
      this.terminal = { confirmed: false, attempted: false };
      this.host.requestUpdate();
    } else this.#send();
  }
  #missing() {
    return missingRefundRight(
      this.#parts.map((p) => p.right),
      this.permissions,
    );
  }
  #lost = false;
  refreshFailed = false;
  readFailed(message: string) {
    this.#lost = false;
    this.terminal = undefined;
    this.refreshFailed = true;
    this.refusal = message;
    this.host.requestUpdate();
  }
  stepView() {
    if (this.#lost) {
      const part = this.#parts[0]!;
      return lostStep(
        {
          kind: "lost",
          way: part.paymentId,
          ...(part.cash ? { cashInstead: true } : {}),
          amount: part.amount,
          needs: [],
          refusal: null,
          ids: null,
        },
        undefined,
        this.busy,
        {
          close: () => {
            if (!this.busy) void this.#leaveStep();
          },
          resend: () => this.#send(),
        },
        "cancel",
      );
    }
    const step = this.terminal;
    if (!step) return;
    const part = this.#parts[0]!;
    const need = this.#missing();
    return terminalStep(
      { expected: [{ kind: "refund", amount: part.amount, way: part.paymentId }] },
      { ...step, sending: this.busy, needs: need ? [need] : [] },
      {
        confirm: (checked) => {
          step.confirmed = checked;
          this.host.requestUpdate();
        },
        back: () => void this.#leaveStep(),
        record: () => {
          step.attempted = true;
          this.host.requestUpdate();
          if (step.confirmed) this.#send();
        },
      },
      "cancel",
    );
  }
  #leaveStep() {
    return this.#given.length ? this.#finish() : this.refresh();
  }
  history(balance: BillBalance, timeZone: string, capabilities: readonly string[]) {
    return paymentHistory(balance, timeZone, undefined, false, (r) =>
      refundActions(
        balance,
        r,
        {
          api: this.api,
          permissions: this.permissions,
          capabilities,
          refresh: async (answer) => {
            if (this.signal.aborted) return;
            const waiting = answer.payments.some((p) => p.refunds.some(waitingForSumUp));
            if (!waiting) {
              this.#pending = undefined;
              this.ending = undefined;
            }
            this.refusal = undefined;
            this.refreshFailed = false;
            await this.refresh(undefined, undefined, answer);
          },
        },
        true,
      ),
    );
  }
  checkAgain(waiting: boolean | undefined) {
    if (!waiting && !this.#pending && !this.refreshFailed) return nothing;
    return html`<wt-button
      variant="primary"
      data-check-again
      ${ignoreEarlyPress()}
      .loading=${this.busy}
      .disabled=${this.busy}
      @click=${() => (this.#pending ? this.#send() : void this.refresh())}
      >${t("give_back.check_again")}</wt-button
    >`;
  }
  approvalView() {
    if (!this.approval) return nothing;
    return html`<till-supervisor-override-dialog
      .reason=${this.#parts[0]?.outside ? t("refund_payout.pin") : undefined}
      .authorizers=${this.approval.people}
      .error=${this.approval.error ?? null}
      @override-cancel=${() => {
        if (!this.busy) {
          this.approval = undefined;
          this.host.requestUpdate();
        }
      }}
      @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
        event.stopPropagation();
        this.#send(event.detail);
      }}
    ></till-supervisor-override-dialog>`;
  }
  #send(override?: OverrideConfirmDetail) {
    if (this.busy || this.signal.aborted) return;
    this.busy = true;
    this.refusal = undefined;
    this.host.requestUpdate();
    void holdingReload(this.host, async () => {
      try {
        await this.#pay(override);
      } finally {
        this.busy = false;
        this.host.requestUpdate();
      }
    });
  }
  async #approve(right?: RefundRight) {
    const people = await readRefundAuthorizers(this.api, right);
    if (people) this.approval = { people };
    else this.refusal = t("bill_refund.approvers_failed");
  }
  async #pay(override?: OverrideConfirmDetail) {
    const need = this.#missing();
    if (!override && need) return this.#approve(need);
    const first = this.#parts[0];
    const source = first?.cash ? this.drawer.request : {};
    // Joined already when this sends the same request again.
    const joined = !!first && first.from.length > 1;
    const several = joined || (first?.cash && this.#parts.length > 1 && this.ownDrawer());
    const split = (source.drawer || first?.outside || several) && this.choice?.shares;
    if (split)
      this.#parts = [
        {
          ...first!,
          right: need,
          amount: sumOf(this.#parts.map((p) => p.amount)),
          from: this.#parts.flatMap((p) => p.from),
        },
      ];
    for (const { part, submission: keyed } of refundSubmissions(
      this.bill,
      this.#parts,
      (part) => ({
        ...(part.overpaid
          ? {
              appliedAmount: part.amount,
              tipAmount: "0.00",
              overpaid: true as const,
              reason: t("bill_pay.overpaid"),
            }
          : {
              appliedAmount: "0.00",
              tipAmount: part.amount,
              keptTip: true as const,
              reason: t("bill_pay.tip"),
            }),
        ...source,
        ...(split ? { split: true } : {}),
        ...(part.cashInstead ? { cashInstead: true } : {}),
        ...(part.outside ? { outside: true, ...sentNote("outside_waitron", this.note(part)) } : {}),
        ...(part.manual ? { manualConfirmed: true } : {}),
      }),
      this.retry.submission,
    )) {
      if (this.signal.aborted) return;
      const submission = this.#pending?.submission ?? keyed;
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      try {
        const result = await this.api.refundBillPayment(
          this.bill,
          part.paymentId,
          { ...submission.request, override },
          { signal: limit.signal },
        );
        this.#lost = false;
        this.retry.submission = null;
        if (result.refund.state === "pending") {
          this.#pending = {
            submission,
            sumUp: result.balance.payments.some((p) =>
              p.refunds.some((r) => r.id === result.refund.id && waitingForSumUp(r)),
            ),
          };
          this.approval = undefined;
          this.ending = this.#result(true);
          await this.refresh(undefined, this.ending, result.balance);
          return;
        }
        this.#pending = undefined;
        const { state, returned } = result.refund;
        if (state === "failed")
          return this.#finish(returned ? undefined : t("tender_refund.failed"), returned);
        if (source.drawer) rememberRefundDrawer(source.drawer);
        this.#given.push({
          amount: part.amount,
          from: part.from,
          way: part.cash
            ? "cash"
            : part.outside
              ? "outside_waitron"
              : part.manual
                ? "terminal"
                : "card",
          replayed: result.replayed === true,
        });
      } catch (error) {
        const earlier = this.retry.submission;
        this.retry.submission = unansweredAfter(submission, error, this.#lost);
        if (this.retry.submission?.unconfirmed) {
          this.ending = undefined;
          this.#lost = true;
          this.approval = undefined;
          this.terminal = undefined;
          return;
        }
        const refusal = refusalOf(error);
        if (signInEnded(this.host, refusal.code)) return;
        const unsettled = refusedBeforeRoute(error) || /^(pin|authorization)\./.test(refusal.code);
        if (earlier?.unconfirmed && unsettled) this.retry.submission = earlier;
        if (this.#pending) {
          this.#lost = false;
          this.approval = undefined;
          this.ending = this.#result(true);
          this.refusal = checkRefusalText(refusal);
          return;
        }
        if (refusal.code === "drawer.assignment_changed") {
          this.approval = undefined;
          this.#lost = false;
          return void this.drawer.load(this.api, true);
        }
        if (refusal.code === "bill.refund_exceeds_payment")
          return this.#finish(
            part.overpaid ? codeMessage("bill.overpaid_changed") : t("find_page.tip_changed"),
          );
        if (!override && refusal.code === "authorization.not_permitted")
          return this.#approve(refusedRight(error));
        if (override && this.approval && refusal.code.startsWith("pin.")) {
          this.approval.error = approverRefusal(error, override.personId);
          return;
        }
        if (refusal.code === "tender.refunded_elsewhere" && !this.#given.length)
          return this.#finish(undefined, refusal.money);
        if (!this.signal.aborted) await this.#finish(refusalWords(refusal, false, null));
        return;
      } finally {
        limit.done();
      }
      this.approval = undefined;
      this.terminal = undefined;
    }
    if (!this.signal.aborted) await this.#finish();
  }
}

export function tipSheet(
  {
    row,
    timeZone,
    balance,
    error,
    refund,
    noDrawer,
    ending = refund?.ending,
    refusal = refund?.refusal,
  }: {
    row: TransactionRow;
    timeZone: string;
    balance?: BillBalance;
    refund?: TipRefund;
    noDrawer?: boolean;
    ending?: RefundEnding;
    refusal?: string;
    error?: FailedReadView;
  },
  loading: TemplateResult,
  capabilities: readonly string[],
  close: () => void,
  retry: () => void,
  { compactKeys: compact, tight, tightest }: DialogKeysFit,
) {
  const payments = (balance?.payments ?? []).filter((p) => p.state === "received");
  const undecided = row.type === "overpaid";
  const busy = refund?.busy;
  const step = refund?.stepView();
  const title = tipTitle(row);
  const day = (at: string) =>
    formatBusinessDate(calendarDateKey(new Date(at), timeZone), currentLocale());
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const waiting =
    row.keptTips?.some((s) => !isZeroDecimal(decimal(s.pending))) ||
    balance?.payments.some((p) => p.refunds?.some((r) => r.state === "pending"));
  const sumUp =
    refund &&
    balance?.payments.some((p) =>
      p.refunds.some((r) => waitingForSumUp(r) && r.lastLookupAnswer !== null),
    );
  const blocked =
    refund?.refreshFailed ||
    waiting ||
    refund?.ending?.mark ||
    refund?.ending?.title === "give_back.result_waiting";
  const destinations = balance?.refundDestinations?.[undecided ? "overpaid" : "keptTip"];
  const allowed =
    destinations?.filter(({ method, paymentId }) =>
      refundMethodAllowed(
        { method, manual: payments.find((p) => p.id === paymentId)?.entry === "manual" },
        capabilities,
      ),
    ) ?? [];
  const offers = noDrawer ? waysWithoutDrawer(allowed, payments) : allowed;
  const tip = keepableOverpaid(balance ?? null);
  const total = undecided ? refundableOverpaid(balance ?? null) : remainingTip(row);
  const chosen = refund?.choice;
  // A refund under way, or waiting for a PIN, keeps the way it was pressed with.
  if (chosen && !step && !blocked && !refund.busy && !refund.approval) {
    const next =
      offers.find(
        ({ available, method, paymentId }) =>
          available &&
          method === chosen.method &&
          (method !== "card" || paymentId === chosen.paymentId),
      ) ?? openingWay(offers, payments);
    if (next) refund.choice = next;
    else refund.choose();
  }
  const selected = refund?.choice;
  if (refund && balance && total && selected && !step && !blocked) {
    const cash = selected.method === "cash";
    const shown = refund.typed ?? total;
    const amount = refundAmount(shown, total);
    refund.drawer.uncounted = cash && uncountedCash(payments, selected, amount ?? total);
    const parts =
      amount === null
        ? []
        : payouts(row, balance, selected, amount, !!refund.drawer.request.drawer);
    const giving = parts.length ? sumOf(parts.map((part) => part.amount)) : null;
    // The rest of a kept tip stays as the tip; the rest of an overpayment is still overpaid.
    const due = undecided ? total : amount;
    const left = giving && due && subtractDecimal(decimal(due), giving);
    const error = refund.feedback.error(
      shown.trim() === "" ? EMPTY_REQUIRED : amount === null ? refundAmountInvalid(total) : "",
    );
    const entry = amountEntry({
      name: "amount",
      label: t("bill_refund.amount"),
      compact,
      wideField: true,
      required: true,
      value: shown,
      padValue: refund.typed ?? "",
      error,
      disabled: refund.busy,
      change: (event) => {
        event.stopPropagation();
        refund.type(event.detail.value);
      },
      enter: () => {
        if (refund.typed !== null) pressIfEnabled(refund.button);
      },
    });
    const unsure = maybeRefunded(refund.inDoubt(undecided));
    const red = refusal || (cash && refund.drawer.error) || unsure;
    const back = () => {
      if (!refund.busy) refund.choose();
    };
    return html`<wt-step-sheet
        ${trackDialog()}
        modal
        form-layout
        focus-sheet
        data-tip
        open
        .busy=${refund.busy}
        .backLabel=${title}
        .ariaLabel=${t("give_back.how")}
        @wt-step-sheet-back=${back}
        @wt-step-sheet-dismiss=${back}
      >
        <div slot="heading">
          <h2>${t("give_back.how")}</h2>
          <span data-refund-total>${t("give_back.title")} · ${money(total)}</span>
        </div>
        <div
          class="tip-actions body"
          ?data-compact=${compact}
          ?data-tight=${tight}
          ?data-tightest=${tightest}
          @keydown=${(event: KeyboardEvent) => submitOnEnter(event, refund.button)}
        >
          ${refund.notice()} ${entry.field}
          ${refundChoices(offers, payments, selected.method === "card" ? selected.paymentId! : selected.method, refund.busy, (o) => refund.choose(o), amount, refund.drawer.field(refund.busy), { payments, timeZone }, refund.noteField(undecided))}
          ${entry.pad}
        </div>
        ${refundFooter(
          html`<wt-form-actions .error=${red}>
            ${tightest && red && !Number(left) ? nothing : leftToRefund(left)}
            <wt-button
              variant="primary"
              data-refund-continue
              .loading=${refund.busy || (cash && refund.drawer.loading)}
              ?disabled=${refund.busy || !!error || (cash && refund.drawer.blocked())}
              ${ignoreEarlyPress()}
              @click=${() => refund.start(parts)}
              >${giving ? refundText(money(giving), selected.method) : t("bill_pay.refund")}</wt-button
            >
          </wt-form-actions>`,
        )} </wt-step-sheet
      >${refund.approvalView()}`;
  }
  const first = openingWay(offers, payments, undefined, refund?.inDoubt(undecided));
  const action =
    !refund || blocked || !first || !total
      ? nothing
      : html`<wt-button
          variant=${undecided ? "secondary" : "primary"}
          ?disabled=${busy}
          ${ignoreEarlyPress()}
          @click=${() => refund.choose(first)}
          >${fill(t("bill_refund.continue"), { amount: money(total) })}</wt-button
        >`;
  return html`<wt-step-sheet
      ${trackDialog()}
      modal
      form-layout
      focus-sheet
      .busy=${busy ?? false}
      data-tip
      .open=${true}
      .ariaLabel=${title}
      .closeLabel=${t("bill_pay.close")}
      @wt-step-sheet-dismiss=${busy ? nothing : close}
    >
      <h2 slot="heading">${ending ? t(ending.title) : title}</h2>
      ${!ending && refund ? refund.notice() : nothing} ${ending ? refundResult(ending) : nothing}
      ${
        ending && !balance
          ? nothing
          : (step?.body ??
            html`<div class="bill-order-totals">
              <p>
                ${[row.businessDay ? formatBusinessDate(row.businessDay, currentLocale()) : day(row.issuedAt), row.invoiceNumber && fill(t(row.issuedAtDayClose ? "find_page.closed_receipt" : "find_page.tip_receipt"), { number: row.invoiceNumber })].filter(Boolean).join(" · ")}
              </p>
              ${
                error
                  ? firstReadNotice(error, retry, true)
                  : !balance
                    ? loading
                    : html`${billPayBalance(balance)}
                      ${sumUp ? refund.history(balance, timeZone, capabilities) : paymentHistory(balance, timeZone)}`
              }
            </div>`)
      }
      ${
        step || !undecided
          ? nothing
          : html`<div class="tip-actions">
              ${action}
              ${
                refund?.canKeep && !blocked && tip
                  ? overpaidActions(tip, {
                      busy: !!busy,
                      keeping: refund.keeping,
                      onKeepAsTip: (amount) => void refund?.keep(amount),
                    })
                  : nothing
              }
            </div>`
      }
      ${formMessage(refusal ?? "")}
      <wt-form-actions
        slot="footer"
        .error=${step?.footer.error ?? ""}
        ?stacked=${!!step && matchMedia(UPRIGHT_PHONE).matches}
      >
        ${
          step
            ? html`${step.footer.others} ${step.footer.main}`
            : html`<wt-button slot="cancel" variant="secondary" ?disabled=${busy} @click=${close}
                  >${t("bill_pay.close")}</wt-button
                >
                ${undecided ? nothing : action}${sumUp ? nothing : refund?.checkAgain(waiting)}`
        }
      </wt-form-actions> </wt-step-sheet
    >${refund?.approvalView()}`;
}

export const tipActionStyles = css`
  ${refundWayStyles}
  .tip-actions [data-how] {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .tip-actions [data-how],
  .tip-actions {
    margin-block-start: var(--wt-space-1);
    display: grid;
    gap: var(--wt-space-2);
  }
  .tip-actions.body {
    display: flex;
    flex-direction: column;
  }
  /* Positioned, so the sheet's scroller clips the keypad's hidden words. */
  .tip-actions till-numeric-pad[compact] {
    position: relative;
    max-inline-size: none;
  }
  .tip-actions .bill-money-actions {
    display: grid;
    justify-content: stretch;
  }
  .tip-actions wt-button {
    --wt-tap-min: var(--wt-form-actions-button-height, inherit);
    --wt-action-font-size: var(--wt-form-actions-button-font-size, inherit);
  }
`;
