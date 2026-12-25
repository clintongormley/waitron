import { nothing, type TemplateResult } from "lit";
import type { CloseWay } from "../state/close-paid-bill.js";
import { renderOrderFoot, type CounterFoot } from "./order-foot.js";
import type { TillTenderPay } from "./tender-pay.js";

/** `pay` runs Pay's own checks, then opens Pay or closes the order `close`'s way. */
export function renderCounterFoot(
  host: TillTenderPay,
  foot: CounterFoot,
  { pay, send }: { pay(close?: CloseWay): void; send(): void },
): TemplateResult {
  const empty = host.store.lineCount === 0;
  const { closes } = foot;
  return renderOrderFoot({
    counter: true,
    closes: closes && {
      ...closes,
      checking: () => host.busy || host.checkingTender,
      onPress: (way) => (closes.saves ? pay(way) : closes.onPress(way)),
    },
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
