import { overpaidActions } from "./bill-money-notice.js";
import { codeMessage } from "../i18n/codes.js";
import { formMessage } from "@waitron/ui";
import { UPRIGHT_PHONE } from "../widgets/chooser-styles.js";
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
import type { BillBalance } from "../api/payments-api.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { refundMethodAllowed } from "../state/tender-refund.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { FailedReadView } from "../state/first-read.js";
import { PAYMENT_METHODS } from "../widgets/bill-payments-list.js";
import { billTotalPair } from "../widgets/bill-total-pair.js";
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
  cashToHandOver,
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
import {
  refusedBeforeRoute,
  refundSubmissionFor,
  refusalOf,
  unansweredAfter,
  type RefundSubmission,
} from "../state/bill-payment.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { refundNeed, refusedRight, type RefundRight } from "../state/bill-state.js";
import { readRefundAuthorizers } from "./till-bill-refund.js";
import {
  approverRefusal,
  type OverrideConfirmDetail,
  type ApproverRefusal,
} from "../widgets/supervisor-override-dialog.js";
import "@waitron/ui/src/components/wt-switch.js";

type TipPayout = {
  overpaid: boolean;
  right?: RefundRight;
  paymentId: string;
  amount: string;
  cashInstead: boolean;
  manual: boolean;
  cash: boolean;
};

function payouts(row: TransactionRow, balance: BillBalance, cash: boolean): TipPayout[] {
  return balance.payments.flatMap((payment) => {
    if (
      payment.state !== "received" ||
      (payment.method !== "card" && (!cash || payment.method !== "cash"))
    )
      return [];
    const overpaid = row.type === "overpaid";
    const amount = overpaid
      ? subtractDecimal(decimal(payment.refundableWithoutOwing!), decimal(payment.refundable!.tip))
      : (row.keptTips ?? [])
          .filter((s) => s.paymentId === payment.id)
          .reduce<string>((total, s) => moneyPlus(total, s.refundable), "0.00");
    return isZeroDecimal(decimal(amount))
      ? []
      : [
          {
            cash,
            overpaid,
            right: refundNeed(payment, cash, !overpaid),
            paymentId: payment.id,
            amount,
            cashInstead: cash && payment.method === "card",
            manual: !cash && payment.entry === "manual",
          },
        ];
  });
}

export class TipRefund {
  busy = false;
  approval?: { people: StaffMember[]; error?: ApproverRefusal };
  terminal?: { confirmed: boolean; attempted: boolean };
  #parts: TipPayout[] = [];
  #given: GivenBack[] = [];
  sending(cash: boolean) {
    return this.busy && this.#parts[0]?.cash === cash;
  }
  #pending?: RefundSubmission;
  #finish(refusal?: string) {
    return this.refresh(refusal, this.#result(!!this.#pending));
  }
  #result(waiting = false): RefundEnding {
    const title = resultTitle({
      back: this.#given.length > 0,
      waiting,
      left: this.#parts.length > 0,
    });
    const cash = this.#given.filter((part) => part.way === "cash");
    return {
      ...title,
      heading: waiting
        ? fill(t("give_back.waiting_amount"), {
            amount: formatMoney(this.#parts[0]!.amount, currentLocale()),
          })
        : refundedHeading(this.#given),
      now: cash.length ? [cashToHandOver(sumOf(cash.map((part) => part.amount)))] : [],
      details: waiting
        ? [
            ...refundedLines(this.#given),
            fill(t("give_back.pending"), {
              amount: formatMoney(this.#parts[0]!.amount, currentLocale()),
            }),
          ]
        : [],
    };
  }
  constructor(
    private host: LitElement,
    private api: TillApi,
    private permissions: string[],
    private retry: { submission: RefundSubmission | null },
    private bill: string,
    private signal: AbortSignal,
    private refresh: (refusal?: string, ending?: RefundEnding, pending?: boolean) => Promise<void>,
    public refusal?: string,
    public ending?: RefundEnding,
  ) {}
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
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      await holdingReload(this.host, () =>
        this.api.keepOverpaidAsTip(
          this.bill,
          crypto.randomUUID(),
          { overpaid },
          { signal: limit.signal },
        ),
      );
    } catch (error) {
      const refusal = refusalOf(error);
      if (this.signal.aborted || signInEnded(this.host, refusal.code)) return;
      if (refusal.code === "network" || refusal.code === "server.internal")
        this.readFailed(t("deferred_close.unanswered"));
      else if (refusal.code === "working_order.not_open")
        await this.refresh(codeMessage("bill.overpaid_changed"));
      else await this.refresh(refusalWords(refusal, false, null));
      return;
    } finally {
      limit.done();
      this.busy = false;
      this.host.requestUpdate();
    }
    if (!this.signal.aborted) await this.refresh();
  }
  start(parts: TipPayout[]) {
    if (this.busy) return;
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
    return this.#parts.find((p) => p.right && !this.permissions.includes(p.right))?.right;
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
  checkAgain(waiting: boolean | undefined) {
    if (!waiting && !this.#pending && !this.refreshFailed) return nothing;
    return html`<wt-button
      variant="primary"
      data-check-again
      .loading=${this.busy}
      .disabled=${this.busy}
      @click=${() => (this.#pending ? this.#send() : void this.refresh())}
      >${t("give_back.check_again")}</wt-button
    >`;
  }
  approvalView() {
    if (!this.approval) return nothing;
    return html`<till-supervisor-override-dialog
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
    while (this.#parts.length && !this.signal.aborted) {
      const part = this.#parts[0]!;
      const submission =
        this.#pending ??
        refundSubmissionFor(
          this.bill,
          part.paymentId,
          {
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
            ...(part.cashInstead ? { cashInstead: true } : {}),
            ...(part.manual ? { manualConfirmed: true } : {}),
          },
          this.retry.submission,
        );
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
          this.#pending = submission;
          this.approval = undefined;
          this.ending = this.#result(true);
          await this.refresh(undefined, this.ending, true);
          return;
        }
        this.#pending = undefined;
        if (result.refund.state === "failed") return this.#finish(t("tender_refund.failed"));
        this.#given.push({
          amount: part.amount,
          way: part.cash ? "cash" : part.manual ? "terminal" : "card",
        });
      } catch (error) {
        this.retry.submission = unansweredAfter(submission, error, this.#lost);
        const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
        const uncertain =
          !refusedBeforeRoute(error) &&
          (typeof code !== "string" ||
            code === "server.internal" ||
            (typeof status === "number" && status >= 500));
        if (this.retry.submission?.unconfirmed || (this.retry.submission && uncertain)) {
          this.ending = undefined;
          this.#lost = true;
          this.approval = undefined;
          this.terminal = undefined;
          return;
        }
        const refusal = refusalOf(error);
        if (signInEnded(this.host, refusal.code)) return;
        if (this.#pending) {
          this.#lost = false;
          this.approval = undefined;
          this.ending = this.#result(true);
          this.refusal = checkRefusalText(refusal);
          return;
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
        if (!this.signal.aborted) await this.#finish(refusalWords(refusal, false, null));
        return;
      } finally {
        limit.done();
      }
      this.#parts.shift();
      this.approval = undefined;
      this.terminal = undefined;
      if (this.#parts[0]?.manual) return this.#next();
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
    ending = refund?.ending,
    refusal = refund?.refusal,
  }: {
    row: TransactionRow;
    timeZone: string;
    balance?: BillBalance;
    refund?: TipRefund;
    ending?: RefundEnding;
    refusal?: string;
    error?: FailedReadView;
  },
  loading: TemplateResult,
  capabilities: readonly string[],
  close: () => void,
  retry: () => void,
) {
  const payments = (balance?.payments ?? []).filter((p) => p.state === "received");
  const undecided = row.type === "overpaid";
  const original = (p: BillBalance["payments"][number]) =>
    moneyPlus(moneyPlus(p.applied, p.tip), p.held ?? "0.00");
  const gross = sumOf(payments.map(original));
  const paid = undecided
    ? subtractDecimal(
        gross,
        sumOf(
          payments.flatMap((p) =>
            (p.refunds ?? [])
              .filter((r) => r.state === "completed")
              .map((r) => moneyPlus(r.appliedAmount, r.tipAmount)),
          ),
        ),
      )
    : gross;
  const busy = refund?.busy;
  const step = refund?.stepView();
  const title = tipTitle(row);
  const time = (at: string) => clockTime(new Date(at), timeZone);
  const day = (at: string) =>
    formatBusinessDate(calendarDateKey(new Date(at), timeZone), currentLocale());
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const waiting =
    row.keptTips?.some((s) => !isZeroDecimal(decimal(s.pending))) ||
    balance?.payments.some((p) => p.refunds?.some((r) => r.state === "pending"));
  const blocked =
    refund?.refreshFailed ||
    waiting ||
    refund?.ending?.mark ||
    refund?.ending?.title === "give_back.result_waiting";
  const action = (cash: boolean) => {
    if (!balance || blocked) return nothing;
    const parts = payouts(row, balance, cash).filter((part) =>
      refundMethodAllowed({ method: cash ? "cash" : "card", manual: part.manual }, capabilities),
    );
    if (!parts.length) return nothing;
    const amount = money(parts.reduce<string>((total, p) => moneyPlus(total, p.amount), "0.00"));
    return html`<wt-button
      .loading=${refund?.sending(cash) ?? false}
      ?disabled=${busy}
      @click=${() => refund?.start(parts)}
      >${fill(t(cash ? "give_back.uw_cash" : "give_back.uw_card_any"), { amount })}</wt-button
    >`;
  };
  const cash = action(true);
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
      ${ending ? refundResult(ending) : nothing}
      ${
        ending && !balance
          ? nothing
          : (step?.body ??
            html`<div class="bill-order-totals">
              <p>
                ${[row.businessDay ? formatBusinessDate(row.businessDay, currentLocale()) : day(row.issuedAt), row.invoiceNumber && fill(t(undecided ? "find_page.closed_receipt" : "find_page.tip_receipt"), { number: row.invoiceNumber })].filter(Boolean).join(" · ")}
              </p>
              ${
                error
                  ? firstReadNotice(error, retry, true)
                  : !balance
                    ? loading
                    : html` <dl>
                          <div>${billTotalPair(t("bill_pay.total"), balance.total)}</div>
                          ${
                            undecided && balance.tips && !isZeroDecimal(decimal(balance.tips))
                              ? html`<div>${billTotalPair(t("bill_pay.tip"), balance.tips)}</div>`
                              : nothing
                          }
                          <div>${billTotalPair(t("bill_pay.paid"), paid)}</div>
                          <div data-last>
                            ${undecided ? billTotalPair(t("bill_pay.overpaid"), balance.overpaid!) : billTotalPair(t("bill_pay.tip"), remainingTip(row))}
                          </div>
                        </dl>
                        ${undecided ? html`<p>${t(row.tableName ? "find_page.undecided_detail" : "find_page.undecided_counter")}</p>` : tipHistory(row, time, day, money)}
                        ${payments.map((p) => html`<wt-menu-row .label=${p.cardLast4 ? fill(t("bill_refund.card_digits"), { last4: p.cardLast4 }) : t(PAYMENT_METHODS[p.method])} .description=${time(p.receivedAt ?? p.createdAt)} .value=${money(original(p))}><wt-icon slot="leading" name=${p.method === "card" ? "card" : "cash"} size="lg"></wt-icon></wt-menu-row>`)}`
              }
            </div>`)
      }
      ${
        step
          ? nothing
          : html`<div class="tip-actions">
              ${cash} ${action(false)}
              ${
                undecided &&
                refund?.canKeep &&
                !blocked &&
                balance?.overpaid &&
                !isZeroDecimal(decimal(balance.overpaid))
                  ? overpaidActions(balance.overpaid, {
                      busy: !!busy,
                      keeping: refund.keeping,
                      onKeepAsTip: (amount) => void refund?.keep(amount),
                    })
                  : nothing
              }
              ${cash === nothing ? nothing : html`<p class="tip-permission">${t("find_page.tip_permission")}</p>`}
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
                >${refund?.checkAgain(waiting)}`
        }
      </wt-form-actions> </wt-step-sheet
    >${refund?.approvalView()}`;
}

function tipHistory(
  row: TransactionRow,
  time: (at: string) => string,
  day: (at: string) => string,
  money: (amount: string) => string,
) {
  type Event = { at: string; by: string; amount: string; method?: "cash" | "card" };
  const events = new Map<string, Event>();
  function add(event: Event) {
    const key = JSON.stringify([event.at, event.by, event.method]);
    const previous = events.get(key);
    if (previous) previous.amount = moneyPlus(previous.amount, event.amount);
    else events.set(key, event);
  }
  let pending = "0.00";
  for (const share of row.keptTips ?? []) {
    add({ at: share.keptAt, by: share.keptBy, amount: share.amount });
    for (const refund of share.refunds) add({ ...refund });
    pending = moneyPlus(pending, share.pending);
  }
  const lines = [...events.values()]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ at, by, amount, method }) => {
      if (events.size === 1) {
        const [before, after] = t("find_page.kept_by").split("{name}");
        return html`<p>${before}<strong>${by}</strong>${after}, ${time(at)}.</p>`;
      }
      const message =
        method === "cash"
          ? t("find_page.tip_cash")
          : method === "card"
            ? t("find_page.tip_card")
            : t("find_page.tip_kept");
      const when = day(at) === day(row.issuedAt) ? time(at) : [day(at), time(at)].join(" · ");
      return html`<p>${fill(message, { name: by, amount: money(amount) })}, ${when}</p>`;
    });
  return html`${lines}${isZeroDecimal(decimal(pending)) ? nothing : html`<p>${fill(t("bill_pay.refund_waiting"), { amount: money(pending) })}</p>`}`;
}

export const tipActionStyles = css`
  .tip-actions {
    display: grid;
    gap: var(--wt-space-2);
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
