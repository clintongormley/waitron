import { counterFailedCard } from "../state/counter-owed.js";
import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { formMessage } from "@waitron/ui";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { reservedOf } from "../state/bill-state.js";
import { secondCardQuestion } from "./card-waiting.js";
import { moneyPlus, refusalOf } from "../state/bill-payment.js";
import { refusalText } from "./pay-refusal.js";
import { countedPaid, pendingRows } from "./bill-payments-list.js";
import { firstReadNotice } from "./first-read-notice.js";
import { paymentTaken } from "./payment-taken.js";
import type { TillTenderPay } from "./tender-pay.js";

export class TenderPayPending {
  #refused?: { bill: BillBalance; message?: string };

  message(timeout = false, slot?: string) {
    if (this.#refused && this.#refused.bill === this.host.directBalance)
      return this.#refused.message
        ? formMessage(this.#refused.message)
        : timeout
          ? nothing
          : formMessage(t("deferred_close.payment_unconfirmed"));
    const card = this.replacement;
    if (timeout) return nothing;
    if (card)
      return formMessage(
        fill(t("bill_pay.unanswered_card"), {
          amount: formatMoney(moneyPlus(card.applied, card.tip), currentLocale()),
        }),
        slot,
      );
    if (this.host.owedRefused || (this.host.counterFoot?.message ?? nothing) !== nothing)
      return nothing;
    const warning = counterFailedCard(this.host.store, this.host.directBalance);
    return warning ? formMessage(warning, slot) : nothing;
  }

  collected?: { visit: number; change: string | null; slip?: string };

  constructor(private readonly host: TillTenderPay) {}

  get replacement() {
    const bill = this.host.directBalance;
    if (!bill || compareDecimal(decimal(bill.outstanding), decimal("0")) > 0) return;
    return bill.payments.find((p) => p.canChoose);
  }

  get fullyHeld(): boolean {
    const bill = this.host.directBalance;
    return (
      bill !== undefined &&
      !this.replacement &&
      reservedOf(bill) !== null &&
      compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0
    );
  }

  showCollection(change: string | null, balance: BillBalance, slip?: string) {
    this.host.onBalance?.(balance);
    this.host.shadowRoot?.querySelector<HTMLElement>(".pay")?.blur();
    this.collected = { visit: this.host.store.loadGeneration, change, slip };
    this.host.requestUpdate();
  }

  explain(): boolean {
    if (!this.fullyHeld) return false;
    this.collected = undefined;
    this.#refused = { bill: this.host.directBalance! };
    this.host.requestUpdate();
    return true;
  }

  #question?: { bill: BillBalance; take: () => void };

  offer(bill: BillBalance | undefined = this.host.directBalance, take: () => void) {
    if (!bill || reservedOf(bill) === null) return take();
    this.#question = { bill, take };
    this.host.requestUpdate();
  }

  get readerCheck() {
    if (!this.fullyHeld || this.host.cardProvider === "none") return undefined;
    const waiting = this.host.directBalance?.payments.find(
      (p) => p.entry === "reader" && p.state === "pending",
    );
    return waiting?.canChoose ? undefined : waiting?.submissionId;
  }

  #unread?: { bill: BillBalance; retry: () => Promise<void> };
  receiptRetry() {
    const unread = this.#unread;
    if (!unread || unread.bill !== this.host.directBalance) return;
    const counted = countedPaid(unread.bill);
    return html`<wt-foot-button-bar class="direct-foot">
      <div slot="message">
        ${counted ? t("bill_pay.counted_pending") : nothing}
        ${firstReadNotice(
          { failed: counted ? "paid.receipt_read_failed" : "bill_pay.ticket_unread" },
          unread.retry,
          true,
          this.host.busy,
        )}
      </div>
    </wt-foot-button-bar>`;
  }

  checking = false;

  readonly check = async (
    submissionId: string,
    done?: (balance: BillBalance) => void,
    choice?: BillPaymentView["readerChoice"],
  ) => {
    const { readerApi, directBalance, store } = this.host;
    if (!readerApi || !directBalance || this.checking) return;
    this.checking = true;
    this.host.requestUpdate();
    // Invalidate a deadline read already in flight before checking the provider.
    this.host.onBalance?.(directBalance, false);

    const { id, loadGeneration } = store;
    let message: string | undefined;
    const result = await (
      choice
        ? readerApi.checkBillReaderPayment(id, submissionId, { choice })
        : readerApi.checkBillReaderPayment(id, submissionId)
    ).catch((error: unknown) => {
      if (choice) message = refusalText(refusalOf(error));
      return undefined;
    });
    const balance = result?.sourceBalance ?? result?.balance;
    const finish = async (expected: BillBalance): Promise<void> => {
      const counted =
        balance?.saleId &&
        countedPaid(balance) &&
        result?.payment.readerChoice === "count-paid" &&
        result.payment.state === "pending";
      const ticket =
        balance?.status === "settled" || counted
          ? await readerApi.getFiledTicket(id).catch(() => null)
          : undefined;
      if (
        id !== store.id ||
        loadGeneration !== store.loadGeneration ||
        expected !== this.host.directBalance
      )
        return;
      this.collected = undefined;
      this.#refused = undefined;
      if (ticket === null && balance) {
        this.#unread = { bill: balance, retry: () => finish(balance) };
        this.host.onBalance?.(balance);
        this.host.requestUpdate();
        return;
      }
      if (!result || !balance) {
        this.#refused = { bill: directBalance, message };
        this.host.requestUpdate();
        return;
      }
      this.#unread = undefined;
      if (result.outcome !== "pending" || result.payment?.readerChoice === "replace")
        readerApi.dropWholeBill(id, submissionId);
      const detail = this.host.cardRetryDetail;
      const reader =
        detail?.submissionId === submissionId
          ? this.host.activeReaders.find((r) => r.id === detail.readerId)
          : undefined;
      const payment = result.payment;
      const received = payment?.state === "received";
      if (!ticket && received)
        this.showCollection(
          null,
          balance,
          reader?.printsOwnSlipAutomatically ? undefined : payment.id,
        );
      else this.host.onBalance?.(balance);
      if (choice !== "replace" || payment?.readerChoice === "replace") done?.(balance);
      if (ticket && counted) {
        this.host.directPayment?.settled(ticket, undefined, {
          payment,
          balance,
          update: (next) => {
            if (store.id !== id || store.loadGeneration !== loadGeneration) return;
            const answer = next.payments.find((p) => p.submissionId === submissionId);
            if (answer && answer.state !== "pending") readerApi.dropWholeBill(id, submissionId);
            this.host.onBalance?.(next);
            if (next.status === "settled")
              this.host.directPayment?.settled(
                answer?.state === "received"
                  ? { ...ticket, payment: answer, slipPaymentId: answer.id }
                  : ticket,
                answer?.state === "received" ? reader : undefined,
                undefined,
                next,
              );
          },
        });
      } else if (ticket)
        this.host.directPayment?.settled(
          received ? { ...ticket, payment, slipPaymentId: payment.id } : ticket,
          received ? reader : undefined,
          undefined,
          balance,
        );
    };
    try {
      await finish(directBalance);
    } finally {
      this.checking = false;
      this.host.requestUpdate();
    }
  };

  #rows(submission?: string) {
    return pendingRows(
      {
        balance: this.host.directBalance ?? null,
        checkPending: this.check,
        countPending: (id) => this.check(id, undefined, "count-paid"),
        busy: this.host.busy || this.checking,
      },
      submission,
    );
  }

  timeout(attempt: Pick<BillPaymentView, "submissionId" | "applied" | "tip">, close: () => void) {
    const cancel = () => {
      void this.host.readOwed?.(this.host.store.id).catch(() => undefined);
      close();
    };
    const { directBalance: balance, busy } = this.host;
    const checkPending = (id: string, choice?: BillPaymentView["readerChoice"]) =>
      this.check(id, id === attempt.submissionId ? close : undefined, choice);
    return html`<wt-foot-button-bar class="direct-foot">
      <div slot="message">
        ${pendingRows({ balance: balance ?? null, checkPending, countPending: (id) => checkPending(id, "count-paid"), busy: busy || this.checking }, undefined, attempt)}
        ${this.message(true)}
      </div>
      <div class="actions">
        <wt-button class="switch-tender" variant="secondary" @click=${cancel}
          >${t("card.cancel")}</wt-button
        >
      </div>
    </wt-foot-button-bar>`;
  }

  foot(extras: TemplateResult | typeof nothing, above: TemplateResult, actions: TemplateResult) {
    if (countedPaid(this.host.directBalance))
      return html`<wt-foot-button-bar class="direct-foot">
        <div slot="message" data-counted-paid>
          <strong>${t("paid.title")}</strong>
          ${this.#rows()} ${this.message()} ${above}
        </div>
      </wt-foot-button-bar>`;
    const ask = this.#question;
    if (ask && ask.bill === this.host.directBalance) {
      const back = () => {
        this.#question = undefined;
        this.host.requestUpdate();
      };
      return html`<wt-foot-button-bar class="direct-foot"
        ><div slot="message">
          ${this.#rows()} ${formMessage(t("deferred_close.payment_unconfirmed"))}
          ${secondCardQuestion(this.host.busy, back, () => {
            back();
            ask.take();
          })}
        </div></wt-foot-button-bar
      >`;
    }
    return html`<wt-foot-button-bar class="direct-foot">
      <div slot="message">
        ${this.#rows(this.readerCheck)} ${extras} ${this.message()}
        ${this.collected?.visit === this.host.store.loadGeneration ? paymentTaken(this.collected, false, this.host.directPayment?.slip(this.host.store.id, this.collected.slip), false) : nothing}
        ${above}
      </div>
      ${actions}
    </wt-foot-button-bar>`;
  }
}
