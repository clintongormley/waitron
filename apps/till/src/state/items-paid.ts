import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillPaymentView } from "../api/payments-api.js";
import type { PayLine, PayRequest, PayTaken } from "../widgets/bill-pay-dialog.js";
import { moneyPlus } from "./bill-payment.js";

export function paymentTaken(
  payment: BillPaymentView,
  paidOn: string | undefined,
  reader: string | undefined,
  readerMakesSlip: boolean,
): PayTaken {
  const common = {
    paymentId: payment.id,
    slipPaymentId: readerMakesSlip ? undefined : payment.id,
    ...(paidOn === undefined ? {} : { slipBillId: paidOn }),
  };
  return payment.state === "pending"
    ? { ...common, change: null, pending: payment.applied, reader }
    : {
        ...common,
        change: payment.change,
        ...(reader === undefined || payment.entry !== "reader"
          ? {}
          : { reader, charged: moneyPlus(payment.applied, payment.tip) }),
      };
}

export function paidDishes(asked: PayRequest | null, lines: readonly PayLine[]) {
  if (asked?.choice.kind !== "items") return [];
  return asked.choice.picks.flatMap(({ lineId, units }) => {
    const line = lines.find((line) => line.lineId === lineId);
    return line === undefined
      ? []
      : [{ name: line.name, quantity: units?.toString() ?? line.quantity }];
  });
}

export async function readItemsSource(api: TillApi, source: string) {
  try {
    const balance = await api.getBillBalance(source);
    if (balance.workingOrderId !== source) return null;
    // Settled bills cannot be read through the open order's lines route.
    const due = compareDecimal(decimal(balance.outstanding), decimal("0")) > 0;
    return due
      ? { due: balance.outstanding, lines: (await api.getTabLines(source)).lines }
      : { due: null, lines: [] };
  } catch {
    return null;
  }
}
