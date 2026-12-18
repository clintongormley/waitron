import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import { formMessage } from "@waitron/ui";
import type { BillBalance } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { reservedOf } from "../state/bill-state.js";
import { paymentTaken } from "./payment-taken.js";
import type { TillTenderPay } from "./tender-pay.js";

export class TenderPayPending {
  #explained?: BillBalance;
  collected?: { visit: number; change: string | null };

  constructor(private readonly host: TillTenderPay) {}

  get fullyHeld(): boolean {
    const bill = this.host.directBalance;
    return (
      bill !== undefined &&
      reservedOf(bill) !== null &&
      compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0
    );
  }

  showCollection(change: string | null, balance: BillBalance) {
    this.host.onBalance?.(balance);
    this.host.shadowRoot?.querySelector<HTMLElement>(".pay")?.blur();
    this.collected = { visit: this.host.store.loadGeneration, change };
    this.host.requestUpdate();
  }

  explain(): boolean {
    if (!this.fullyHeld) return false;
    this.collected = undefined;
    this.#explained = this.host.directBalance;
    this.host.requestUpdate();
    return true;
  }

  foot(extras: TemplateResult | typeof nothing, above: TemplateResult, actions: TemplateResult) {
    return html`<wt-foot-button-bar class="direct-foot">
      <div slot="message">
        ${extras}
        ${this.collected?.visit === this.host.store.loadGeneration ? paymentTaken(this.collected, false, undefined, false) : nothing}
        ${this.fullyHeld && this.#explained === this.host.directBalance ? formMessage(t("deferred_close.payment_unconfirmed")) : nothing}
        ${above}
      </div>
      ${actions}
    </wt-foot-button-bar>`;
  }
}
