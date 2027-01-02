import {
  compareDecimal,
  decimal,
  subtractDecimal,
  sumDecimals,
  type Decimal,
  type PendingDiscountView,
} from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { PayLine, PayRequest, PayTaken } from "../widgets/bill-pay-dialog.js";
import type { PendingBillPayment } from "./till-app-types.js";
import { leftOf, moneyPlus } from "./bill-payment.js";
import { billGross } from "./adjust-target.js";
import { portionGroups } from "./portion-groups.js";

export type PaidDishes = Pick<
  PayLine,
  "name" | "quantity" | "unitName" | "hardwareUnit" | "lineNo" | "portionKey"
>[];
export type PaidItems = { amount: string; dishes: PaidDishes; tip: string };

export function payPortionGroups<T extends Pick<PayLine, "portionKey" | "lineNo">>(
  lines: readonly T[],
): T[][] {
  return portionGroups(
    lines,
    (line) => line.portionKey ?? null,
    (line) => line.lineNo,
  );
}

export function paymentTaken(
  payment: BillPaymentView,
  paidOn: string | undefined,
  reader: string | undefined,
  readerMakesSlip: boolean,
  dishes: PaidDishes,
): PayTaken {
  const common = {
    paymentId: payment.id,
    slipPaymentId: payment.fromTip || readerMakesSlip ? undefined : payment.id,
    ...(paidOn === undefined
      ? {}
      : { slipBillId: paidOn, items: { amount: payment.applied, dishes, tip: payment.tip } }),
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

export function paidDishes(asked: PayRequest, lines: readonly PayLine[]): PaidDishes {
  if (asked.choice.kind !== "items") return [];
  return asked.choice.picks.flatMap(({ lineId, units }) => {
    const line = lines.find((line) => line.lineId === lineId);
    return line === undefined
      ? []
      : [
          {
            name: line.name,
            quantity: units?.toString() ?? line.quantity,
            unitName: line.unitName,
            hardwareUnit: line.hardwareUnit,
            lineNo: line.lineNo,
            portionKey: line.portionKey,
          },
        ];
  });
}

export function discountsMatch(
  expected: Decimal | undefined,
  discounts: readonly PendingDiscountView[] = [],
) {
  const total = sumDecimals(discounts.map((d) => decimal(d.takes)));
  return compareDecimal(expected ?? decimal("0"), total) === 0;
}

export function countsOnBill(payment: BillPaymentView) {
  return (
    payment.state === "received" ||
    (payment.state === "pending" && payment.readerChoice !== "replace")
  );
}

export async function readItemsSource(api: TillApi, source: string, counter = false) {
  try {
    const balance = await api.getBillBalance(source);
    if (balance.workingOrderId !== source) return null;
    const due = compareDecimal(decimal(balance.outstanding), decimal("0")) > 0;
    if (!due) return { due: null, lines: [] };
    const [listed, order] = await Promise.all([
      api.getTabLines(source),
      counter ? api.retrievePlacedOrder(source).catch(() => undefined) : undefined,
    ]);
    if (listed.settled) return { due: null, lines: [] };
    const expected = subtractDecimal(billGross(listed.lines), decimal(balance.total));
    const current = order?.revision === listed.revision ? order : undefined;
    if (counter && !discountsMatch(expected, current?.discounts)) return null;
    const payments = balance.payments.filter(countsOnBill).flatMap((payment) => {
      const applied = payment.state === "pending" ? payment.applied : leftOf(payment).applied;
      return compareDecimal(decimal(applied), decimal("0")) > 0
        ? [
            {
              ...(payment.fromTip && { fromTip: true as const }),
              ...(payment.booking && { booking: true as const }),
              method: payment.method as BillPaymentView["method"] | null,
              applied,
              waiting: payment.state === "pending",
            },
          ]
        : [];
    });
    if (balance.alreadyRefunded)
      payments.push({ method: null, applied: balance.alreadyRefunded, waiting: false });
    const deducted = sumDecimals(payments.map(({ applied }) => decimal(applied)));
    if (
      compareDecimal(
        subtractDecimal(decimal(balance.total), deducted),
        decimal(balance.outstanding),
      ) !== 0
    )
      return null;
    return {
      due: balance.outstanding,
      ...(payments.length ? { payments } : {}),
      lines: listed.lines,
      ...(!counter && compareDecimal(expected, decimal("0")) !== 0 ? { expected } : {}),
      ...(current ? { setMenus: current.setMenus, discounts: current.discounts } : {}),
    };
  } catch {
    return null;
  }
}

export async function readPendingTicket(api: TillApi, billId: string) {
  try {
    return await api.getFiledTicket(billId);
  } catch {
    return null;
  }
}

export function takenPayment(balance: BillBalance | null, taken: PayTaken | null) {
  if (taken?.paymentId === undefined || taken.slipBillId !== undefined) return undefined;
  return balance?.payments.find(({ id }) => id === taken.paymentId);
}

export function receivedContribution(balance: BillBalance | null, taken: PayTaken | null) {
  const payment = takenPayment(balance, taken);
  return payment?.kind === "contribution" && payment.state === "received" ? payment : undefined;
}

export function recoveredPayment(
  payment: BillPaymentView,
  entry: PendingBillPayment,
): PayTaken | null {
  const paymentId = payment.id;
  if (payment.state === "pending") {
    const taken: PayTaken = { change: null, paymentId, pending: payment.applied };
    if (entry.request.entry === "reader") taken.onReceipt = entry.onReceipt;
    return taken;
  }
  if (payment.state !== "received") return null;
  if (payment.hasTicket) entry.onReceipt?.(payment);
  return { change: payment.change, paymentId };
}

export function receivedPart(payment: BillPaymentView, taken: PayTaken): PayTaken {
  if (payment.hasTicket) taken.onReceipt?.(payment);
  return settledTaken(payment, taken);
}

export function settledTaken(payment: BillPaymentView, taken: PayTaken): PayTaken {
  return {
    change: payment.change,
    paymentId: payment.id,
    settled: true,
    slipPaymentId: taken.slipPaymentId,
    slipBillId: taken.slipBillId,
    items: taken.items && { ...taken.items, amount: payment.applied, tip: payment.tip },
  };
}
