import { html, nothing, type TemplateResult } from "lit";
import { eventElement } from "../event-element.js";
import type { CloseWay } from "../state/close-paid-bill.js";
import { renderOrderFoot, type CounterFoot } from "./order-foot.js";
import { renderPayInvoiceLine } from "./pay-invoice-line.js";
import type { TillTenderPay } from "./tender-pay.js";

/** `pay` runs Pay's own checks, `checking` while they run, then opens Pay or closes the order
 * `close`'s way. */
export function renderCounterFoot(
  host: TillTenderPay,
  foot: CounterFoot,
  { pay, send, checking }: { pay(close?: CloseWay): void; send(): void; checking(): boolean },
): TemplateResult {
  const empty = host.store.lineCount === 0;
  const { closes } = foot;
  const invoice = closes?.invoice;
  const off = () => host.busy || foot.busy || closes?.waiting === true || checking();
  const message =
    foot.amount !== null && !empty && !foot.payOpen && (foot.message ?? nothing) === nothing
      ? host.pending.message(false, "message")
      : foot.message;
  return renderOrderFoot({
    counter: true,
    closes: closes && {
      ...closes,
      onPress: (way) => (closes.saves ? pay(way) : closes.onPress(way)),
    },
    message: invoice
      ? html`<div
            slot="message"
            @pay-choose-invoice=${(event: Event) =>
              off() || invoice.onChange(eventElement(event, "till-pay-invoice-line"))}
            @pay-receipt-instead=${() => off() || invoice.onReceipt()}
          >
            ${renderPayInvoiceLine(true, false, invoice.shown, null, invoice.readOnly)}
          </div>
          ${message ?? nothing}`
      : message,
    payAmount: host.payOffered ? foot.amount : null,
    payAmountPending: foot.payAmountPending,
    payPrimary: (host.mode === "prepay" || !foot.sendCount) && !host.held,
    preferPay: host.mode === "prepay",
    payLoading: host.busy && host.sendingTender === "pay",
    payDisabled: empty || host.busy,
    sendDisabled: host.busy,
    sendLoading: foot.sendLoading === true,
    sendCount: foot.sendCount,
    counterRound: foot.round && !closes,
    payUnavailable: foot.round && !!foot.sendCount,
    busy: foot.busy,
    onPay: () => pay(),
    onSend: send,
  });
}
