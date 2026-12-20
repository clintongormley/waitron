import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import { formMessage } from "@waitron/ui";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { reservedOf } from "../state/bill-state.js";
import { secondCardQuestion } from "./card-waiting.js";
import { pendingRows } from "./bill-payments-list.js";
import { paymentTaken, pendingCheck } from "./payment-taken.js";
import type { TillTenderPay } from "./tender-pay.js";

export class TenderPayPending {
  #explained?: BillBalance;
  collected?: { visit: number; change: string | null; slip?: string };

  constructor(private readonly host: TillTenderPay) {}

  get fullyHeld(): boolean {
    const bill = this.host.directBalance;
    return (
      bill !== undefined &&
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
    this.#explained = this.host.directBalance;
    this.host.requestUpdate();
    return true;
  }

  #question?: { bill: BillBalance; take: () => void };

  offer(take: () => void) {
    const bill = this.host.directBalance;
    if (!bill || reservedOf(bill) === null) return take();
    this.#question = { bill, take };
    this.host.requestUpdate();
  }

  get readerCheck() {
    if (!this.fullyHeld || this.host.cardProvider === "none") return undefined;
    return this.host.directBalance?.payments.find(
      (p) => p.entry === "reader" && p.state === "pending",
    )?.submissionId;
  }

  #unread?: { bill: BillBalance; retry: () => Promise<void> };
  receiptRetry() {
    const unread = this.#unread;
    if (unread && unread.bill === this.host.directBalance)
      return html`<wt-foot-button-bar class="direct-foot"
        ><div slot="message">${formMessage(t("bill_pay.ticket_unread"))}</div>
        ${pendingCheck(unread.retry, this.host.busy)}</wt-foot-button-bar
      >`;
  }

  readonly check = async (submissionId: string, done?: () => void) => {
    const { readerApi, directBalance, store } = this.host;
    if (!readerApi || !directBalance) return;
    const { id, loadGeneration } = store;
    const result = await readerApi.checkBillReaderPayment(id, submissionId).catch(() => undefined);
    const balance = result?.sourceBalance ?? result?.balance;
    const finish = async (expected: BillBalance): Promise<void> => {
      const ticket =
        balance?.status === "settled"
          ? await readerApi.getFiledTicket(id).catch(() => null)
          : undefined;
      if (
        id !== store.id ||
        loadGeneration !== store.loadGeneration ||
        expected !== this.host.directBalance
      )
        return;
      this.collected = undefined;
      if (ticket === null && balance) {
        this.#unread = { bill: balance, retry: () => finish(balance) };
        this.host.onBalance?.(balance);
        this.host.requestUpdate();
        return;
      }
      if (!result || !balance) {
        this.#explained = directBalance;
        this.host.requestUpdate();
        return;
      }
      this.#unread = undefined;
      if (result.outcome !== "pending") readerApi.dropWholeBill(id, submissionId);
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
      done?.();
      if (ticket)
        this.host.directPayment?.settled(
          received ? { ...ticket, payment, slipPaymentId: payment.id } : ticket,
          received ? reader : undefined,
        );
    };
    await finish(directBalance);
  };

  #rows(submission?: string) {
    return pendingRows(
      {
        balance: this.host.directBalance ?? null,
        checkPending: this.check,
        busy: this.host.busy,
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
    const checkPending = (id: string) =>
      this.check(id, id === attempt.submissionId ? close : undefined);
    return html`<wt-foot-button-bar class="direct-foot">
      <div slot="message">
        ${pendingRows({ balance: balance ?? null, checkPending, busy }, undefined, attempt)}
      </div>
      <div class="actions">
        <wt-button class="switch-tender" variant="secondary" @click=${cancel}
          >${t("card.cancel")}</wt-button
        >
      </div>
    </wt-foot-button-bar>`;
  }

  foot(extras: TemplateResult | typeof nothing, above: TemplateResult, actions: TemplateResult) {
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
        ${this.#rows(this.readerCheck)} ${extras}
        ${this.collected?.visit === this.host.store.loadGeneration ? paymentTaken(this.collected, false, this.host.directPayment?.slip(this.host.store.id, this.collected.slip), false) : nothing}
        ${this.#explained && this.#explained === this.host.directBalance ? formMessage(t("deferred_close.payment_unconfirmed")) : nothing}
        ${above}
      </div>
      ${actions}
    </wt-foot-button-bar>`;
  }
}
