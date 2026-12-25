import { html, nothing, type TemplateResult } from "lit";
import { eventElement } from "../event-element.js";
import type { CloseWay } from "../state/close-paid-bill.js";
import { renderOrderFoot, type CounterFoot } from "./order-foot.js";
import { renderPayInvoiceLine } from "./pay-invoice-line.js";
import type { TillTenderPay } from "./tender-pay.js";

/** `pay` runs Pay's own checks, then opens Pay or closes the order `close`'s way. */
export function renderCounterFoot(
  host: TillTenderPay,
  foot: CounterFoot,
  { pay, send }: { pay(close?: CloseWay): void; send(): void },
): TemplateResult {
  const empty = host.store.lineCount === 0;
  const { closes } = foot;
  const invoice = closes?.invoice;
  const off = () => host.busy || foot.busy || closes?.waiting === true || host.checkingTender;
  return renderOrderFoot({
    counter: true,
    closes: closes && {
      ...closes,
      onPress: (way) => (closes.saves ? pay(way) : closes.onPress(way)),
    },
    aboveMessage:
      invoice &&
      html`<div
        slot="message"
        data-closing-invoice
        @pay-choose-invoice=${(event: Event) =>
          off() || invoice.onChange(eventElement(event, "till-pay-invoice-line"))}
        @pay-receipt-instead=${() => off() || invoice.onReceipt()}
      >
        ${renderPayInvoiceLine(true, false, invoice, null, invoice.readOnly, nothing, off())}
      </div>`,
    message:
      foot.amount !== null && !empty && !foot.payOpen && (foot.message ?? nothing) === nothing
        ? host.pending.message(false, "message")
        : foot.message,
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
