import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { BillPaymentView } from "../api/payments-api.js";
import type { PayLine, PayRequest, PayTaken } from "../widgets/bill-pay-dialog.js";
import { moneyPlus } from "./bill-payment.js";
import { portionGroups } from "./portion-groups.js";

export type PaidDishes = Pick<PayLine, "name" | "quantity" | "lineNo" | "portionKey" | "setMenu">[];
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
    slipPaymentId: readerMakesSlip ? undefined : payment.id,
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
  const picked = new Set(asked.choice.picks.map(({ lineId }) => lineId));
  return asked.choice.picks.flatMap(({ lineId, units }) => {
    const line = lines.find((line) => line.lineId === lineId);
    return line === undefined
      ? []
      : [
          {
            name: line.name,
            quantity: units?.toString() ?? line.quantity,
            lineNo: line.lineNo,
            portionKey: line.portionKey,
            ...(line.setMenu && picked.has(line.setMenu.lineId) ? { setMenu: line.setMenu } : {}),
          },
        ];
  });
}

export async function readItemsSource(api: TillApi, source: string, counter = false) {
  try {
    const balance = await api.getBillBalance(source);
    if (balance.workingOrderId !== source) return null;
    // Settled bills cannot be read through the open order's lines route.
    const due = compareDecimal(decimal(balance.outstanding), decimal("0")) > 0;
    if (!due) return { due: null, lines: [] };
    const [listed, order] = await Promise.all([
      api.getTabLines(source),
      counter ? api.retrievePlacedOrder(source).catch(() => undefined) : undefined,
    ]);
    return {
      due: balance.outstanding,
      lines: listed.lines,
      ...(order?.revision === listed.revision ? { setMenus: order.setMenus } : {}),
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
