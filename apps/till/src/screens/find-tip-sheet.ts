import { html, nothing } from "lit";
import {
  calendarDateKey,
  formatBusinessDate,
  formatMoney,
  decimal,
  isZeroDecimal,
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
import { holdingReload, refusalWords, terminalStep } from "../widgets/give-back-steps.js";
import {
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
  right?: RefundRight;
  paymentId: string;
  amount: string;
  cashInstead: boolean;
  manual: boolean;
};

function payouts(row: TransactionRow, balance: BillBalance, cash: boolean): TipPayout[] {
  return balance.payments.flatMap((payment) => {
    if (
      payment.state !== "received" ||
      (payment.method !== "card" && (!cash || payment.method !== "cash"))
    )
      return [];
    const amount = (row.keptTips ?? [])
      .filter((s) => s.paymentId === payment.id)
      .reduce<string>((total, s) => moneyPlus(total, s.refundable), "0.00");
    return isZeroDecimal(decimal(amount))
      ? []
      : [
          {
            right: refundNeed(payment, cash, true),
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
  constructor(
    private host: LitElement,
    private api: TillApi,
    private permissions: string[],
    private retry: { submission: RefundSubmission | null },
    private bill: string,
    private signal: AbortSignal,
    private refresh: (refusal?: string) => Promise<void>,
    public refusal?: string,
  ) {}
  start(parts: TipPayout[]) {
    if (this.busy) return;
    this.#parts = parts;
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
  terminalView() {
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
        back: () => void this.refresh(),
        record: () => {
          step.attempted = true;
          this.host.requestUpdate();
          if (step.confirmed) this.#send();
        },
      },
    );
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
      const submission = refundSubmissionFor(
        this.bill,
        part.paymentId,
        {
          appliedAmount: "0.00",
          tipAmount: part.amount,
          keptTip: true,
          reason: t("bill_pay.tip"),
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
        this.retry.submission = null;
        if (result.refund.state === "pending") return this.refresh();
        if (result.refund.state === "failed") return this.refresh(t("tender_refund.failed"));
      } catch (error) {
        this.retry.submission = unansweredAfter(submission, error);
        const refusal = refusalOf(error);
        if (!override && refusal.code === "authorization.not_permitted")
          return this.#approve(refusedRight(error));
        if (override && this.approval && refusal.code.startsWith("pin.")) {
          this.approval.error = approverRefusal(error, override.personId);
          return;
        }
        if (!this.signal.aborted) await this.refresh(refusalWords(refusal, false, null));
        return;
      } finally {
        limit.done();
      }
      this.#parts.shift();
      this.approval = undefined;
      this.terminal = undefined;
      if (this.#parts[0]?.manual) return this.#next();
    }
    if (!this.signal.aborted) await this.refresh();
  }
}

export function tipSheet(
  {
    row,
    timeZone,
    balance,
    error,
    refund,
  }: {
    row: TransactionRow;
    timeZone: string;
    balance?: BillBalance;
    refund?: TipRefund;
    error?: FailedReadView;
  },
  capabilities: readonly string[],
  close: () => void,
  retry: () => void,
) {
  const payments = (balance?.payments ?? []).filter((p) => p.state === "received");
  const paid = payments.reduce<string>(
    (sum, p) => moneyPlus(sum, moneyPlus(p.applied, p.tip)),
    "0.00",
  );
  const busy = refund?.busy;
  const terminal = refund?.terminalView();
  const title = tipTitle(row);
  const time = (at: string) => clockTime(new Date(at), timeZone);
  const day = (at: string) =>
    formatBusinessDate(calendarDateKey(new Date(at), timeZone), currentLocale());
  const money = (amount: string) => formatMoney(amount, currentLocale());
  const waiting =
    row.keptTips?.some((s) => !isZeroDecimal(decimal(s.pending))) ||
    balance?.payments.some((p) => p.refunds?.some((r) => r.state === "pending"));
  const action = (cash: boolean) => {
    if (!balance || waiting) return nothing;
    const parts = payouts(row, balance, cash).filter((part) =>
      refundMethodAllowed({ method: cash ? "cash" : "card", manual: part.manual }, capabilities),
    );
    if (!parts.length) return nothing;
    const amount = money(parts.reduce<string>((total, p) => moneyPlus(total, p.amount), "0.00"));
    return html`<wt-button ?disabled=${busy} @click=${() => refund?.start(parts)}
      >${fill(t(cash ? "give_back.uw_cash" : "give_back.uw_card_any"), { amount })}</wt-button
    >`;
  };
  const cash = action(true);
  return html`<wt-step-sheet
      ${trackDialog()}
      modal
      form-layout
      focus-sheet
      data-tip
      .open=${true}
      .ariaLabel=${title}
      .closeLabel=${t("bill_pay.close")}
      @wt-step-sheet-dismiss=${busy ? nothing : close}
    >
      <h2 slot="heading">${title}</h2>
      ${
        terminal?.body ??
        html`<div class="bill-order-totals">
          <p>
            ${[day(row.issuedAt), row.invoiceNumber && fill(t("find_page.tip_receipt"), { number: row.invoiceNumber })].filter(Boolean).join(" · ")}
          </p>
          ${
            error
              ? firstReadNotice(error, retry, true)
              : !balance
                ? html`<p role="status">${t("find_page.loading")}</p>`
                : html` <dl>
                      <div>${billTotalPair(t("bill_pay.total"), balance.total)}</div>
                      <div>${billTotalPair(t("bill_pay.paid"), paid)}</div>
                      <div data-last>${billTotalPair(t("bill_pay.tip"), remainingTip(row))}</div>
                    </dl>
                    ${tipHistory(row, time, day, money)}
                    ${payments.map((p) => html`<wt-menu-row .label=${p.cardLast4 ? fill(t("bill_refund.card_digits"), { last4: p.cardLast4 }) : t(PAYMENT_METHODS[p.method])} .description=${time(p.receivedAt ?? p.createdAt)} .value=${money(moneyPlus(p.applied, p.tip))}><wt-icon slot="leading" name=${p.method === "card" ? "card" : "cash"} size="lg"></wt-icon></wt-menu-row>`)}`
          }
        </div>`
      }
      <wt-form-actions slot="footer" .error=${refund?.refusal ?? ""} stacked
        >${
          terminal
            ? html`${terminal.footer.others} ${terminal.footer.main}`
            : html`${cash} ${action(false)}
                ${cash === nothing ? nothing : html`<p class="tip-permission">${t("find_page.tip_permission")}</p>`}
                <wt-button variant="secondary" ?disabled=${busy} @click=${close}
                  >${t("bill_pay.close")}</wt-button
                >`
        }</wt-form-actions
      > </wt-step-sheet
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
        const [before, after] = t("find_page.kept_at_table").split("{name}");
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
