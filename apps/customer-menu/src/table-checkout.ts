import { formatMoney, isValidEmail, type guestMenuWords } from "@waitron/shared";
import { paymentStatusText } from "@waitron/ui/src/bill-money/part-paid.js";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import { html, nothing } from "lit";
import { postCollection, readPayment, type PaymentStatus } from "./collection-checkout.js";
import type { GuestTable } from "./guest-table.js";

export type PhonePayment = PaymentStatus & { paymentId: string; payUrl: string | null };
type Attempt = {
  body: string;
  language: string;
  billId: string;
  amount: string;
  payment?: PhonePayment;
  stop?: "requested" | "sent";
};
type Words = ReturnType<typeof guestMenuWords>;

export class TableCheckout {
  private bill?: GuestTable["bill"];
  private email = "";
  private attempt?: Attempt;
  private busy = false;
  private opening = false;
  private failure = "";
  private refusedBill?: string;
  private key = "";

  constructor(
    private visit: Promise<string | null>,
    private update: () => void,
  ) {}

  get active() {
    return !!(this.bill || this.attempt);
  }

  async refresh(signal: AbortSignal) {
    const pass = await this.visit;
    if (!pass || signal.aborted || this.busy) return;
    if (!this.key) {
      this.key = "guest-pay:" + pass;
      this.attempt = JSON.parse(sessionStorage.getItem(this.key) ?? "null") as Attempt | undefined;
      this.update();
    }
    const attempt = this.attempt;
    if (!attempt || attempt.payment?.state === "paid") return;
    this.busy = true;
    try {
      sessionStorage.setItem(this.key, JSON.stringify(attempt));
      const payment = attempt.payment;
      if (payment && (attempt.stop === "sent" || (!attempt.stop && payment.payUrl))) {
        const status = await readPayment(payment.paymentId, signal);
        if (signal.aborted) return;
        Object.assign(payment, status);
      } else {
        const stop = attempt.stop === "requested" && payment;
        const url = "/_order/api/payments" + (stop ? "/" + stop.paymentId + "/stop" : "");
        const response = await postCollection(url, stop ? "{}" : attempt.body, pass);
        if (signal.aborted) return;
        if (!response.ok) {
          if (!stop && [400, 401, 409, 410].includes(response.status)) {
            this.refusedBill = attempt.billId;
            this.clear();
            const { error } = (await response.json()) as { error: { code: string } };
            const code =
              error.code === "order.payment_in_flight" ? "payment.in_progress" : error.code;
            this.failure = "pay." + code;
            return;
          }
          throw new Error();
        }
        attempt.payment = ((await response.json()) as { payment: PhonePayment }).payment;
        if (stop) {
          attempt.stop = "sent";
          attempt.payment.payUrl = null;
        }
      }
      this.failure = "";
      const state = attempt.payment!.state;
      if (state === "stopped" || state === "refunded") this.clear();
      else {
        sessionStorage.setItem(this.key, JSON.stringify(attempt));
        const current = attempt.payment!;
        if (!payment?.payUrl && current.payUrl && state === "waiting" && !attempt.stop) {
          sessionStorage.setItem(
            "guest-payment:" + current.paymentId,
            location.pathname +
              "#" +
              encodeURIComponent(attempt.language) +
              "/payment/" +
              current.paymentId,
          );
          if (this.opening) location.assign(current.payUrl);
          this.opening = false;
        }
      }
    } catch {
      this.failure = signal.aborted ? "" : "checkFailed";
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private clear() {
    if (this.attempt?.payment)
      sessionStorage.removeItem("guest-payment:" + this.attempt.payment.paymentId);
    sessionStorage.removeItem(this.key);
    this.attempt = this.bill = undefined;
    this.email = "";
    this.failure = "";
    this.update();
  }

  billChanged(bill: GuestTable["bill"]) {
    if (this.active) return;
    if (
      bill?.billId !== this.refusedBill ||
      !Number(bill?.owed) ||
      (this.failure === "pay.payment.in_progress" && !Number(bill?.waiting))
    )
      this.failure = "";
  }

  refusal(bill: GuestTable["bill"], text: Words["text"]) {
    return bill && bill.billId === this.refusedBill && this.failure && !this.active
      ? (text[this.failure] ?? text.checkFailed!)
      : "";
  }

  button(bill: GuestTable["bill"], text: Words["text"]) {
    if (
      !this.key ||
      !bill ||
      !Number(bill.owed) ||
      Number(bill.waiting) > 0 ||
      this.bill ||
      this.attempt ||
      bill.payments?.some((p) => ["starting", "waiting"].includes(p.state))
    )
      return;
    return html`<wt-button
      @click=${() => {
        this.bill = bill;
        this.failure = "";
        this.update();
      }}
      >${text.pay}</wt-button
    >`;
  }

  view({ text, language }: Words) {
    const attempt = this.attempt;
    const payment = attempt?.payment;
    const bill = this.bill;
    const paid = payment?.state === "paid";
    const submit = () => {
      const table = {
        billId: bill!.billId,
        what: { kind: "everything" },
        toBill: bill!.owed,
        tip: "0.00",
        receipt: { kind: "email", email: this.email, language },
      };
      this.opening = true;
      this.attempt = {
        language,
        billId: table.billId,
        amount: table.toBill!,
        body: JSON.stringify({ submissionId: crypto.randomUUID(), table }),
      };
      this.update();
      void this.refresh(new AbortController().signal);
    };
    const back = () => {
      if (!attempt || paid) return this.clear();
      attempt.stop = "requested";
      this.update();
      void this.refresh(new AbortController().signal);
    };
    return html`${
      bill || attempt
        ? html`<div class="guest-order" lang=${language}>
            ${
              attempt
                ? html`<strong role="status"
                      >${paymentStatusText(language, paid, attempt.stop === "sent")}</strong
                    ><span>${formatMoney(attempt.amount, language)}</span>`
                : html`<strong>${text.everything} · ${formatMoney(bill!.owed!, language)}</strong>
                    <wt-input
                      type="email"
                      label=${text.receiptEmail!}
                      @wt-change=${(event: CustomEvent<{ value: string }>) => {
                        this.email = event.detail.value.trim();
                        this.update();
                      }}
                    ></wt-input>`
            }
            <wt-foot-button-bar class="order-bar">
              ${formMessage(this.failure ? text.checkFailed! : "", "message")}
              <wt-button
                variant="secondary"
                ?disabled=${!!attempt && (!payment || this.busy || !!attempt.stop) && !paid}
                @click=${back}
                >${text.back}</wt-button
              >
              ${
                !attempt
                  ? html`<wt-button ?disabled=${!isValidEmail(this.email)} @click=${submit}
                      >${text.pay}</wt-button
                    >`
                  : !paid && payment?.payUrl && !attempt.stop
                    ? html`<wt-button href=${payment.payUrl}>${text.pay}</wt-button>`
                    : nothing
              }
            </wt-foot-button-bar>
          </div>`
        : nothing
    }`;
  }
}
