import type { LeaveCoordinator } from "@waitron/ui";
import type { OutsideCardDetails } from "../api/payments-api.js";
import { typedMoney } from "../state/bill-payment.js";
import type { PayWay } from "./bill-pay-dialog.js";
import type { Method } from "./bill-pay-refusal-field.js";
import type { TipMode } from "./cash-pay.js";
import { outsideCardValues } from "./outside-card.js";
import { PEOPLE } from "./split-equally-pay.js";

export interface PaymentDraft {
  way: PayWay;
  picks: [number, number][];
  amount: string;
  people: string;
  method: Method;
  tendered: string;
  cardTip: string;
  externalRef: string;
  outside: OutsideCardDetails;
  simulationOutcome: "captured" | "declined" | "attempting";
}
export interface TipDraft {
  mode: TipMode;
  amount: string;
}

function amountKey(value: string): string | { invalid: string } {
  return typedMoney(value) ?? { invalid: value };
}

export function comparablePayment(
  value: PaymentDraft,
  tipsEnabled: boolean,
  keyed: boolean,
  sumUpConnected: boolean,
  simulator: boolean,
): string {
  const choice =
    value.way === "whole"
      ? null
      : value.way === "items"
        ? [...value.picks].sort((a, b) => a[0] - b[0])
        : value.way === "contribution"
          ? amountKey(value.amount)
          : PEOPLE.test(value.people.trim())
            ? Number(value.people.trim())
            : { invalid: value.people };
  const pay =
    value.method === "cash"
      ? { tendered: amountKey(value.tendered) }
      : {
          tip: tipsEnabled ? amountKey(value.cardTip) : null,
          card: keyed
            ? {
                reference: value.externalRef.trim(),
                ...outsideCardValues(value.outside, sumUpConnected),
              }
            : { simulation: simulator ? value.simulationOutcome : null },
        };
  return JSON.stringify({ way: value.way, choice, method: value.method, pay });
}

export function paymentDraftScope(
  leave: LeaveCoordinator | undefined,
  id: object,
  current: () => PaymentDraft,
  comparable: (value: PaymentDraft) => string,
  restore: (value: PaymentDraft) => void,
  parent?: object,
) {
  return leave?.register<PaymentDraft>({
    id,
    parent,
    current,
    snapshot: (value) => ({ ...value, picks: value.picks.map(([line, units]) => [line, units]) }),
    equal: (a, b) => comparable(a) === comparable(b),
    restore,
  });
}

export function tipDraftScope(
  leave: LeaveCoordinator | undefined,
  id: object,
  parent: object,
  current: () => TipDraft,
  restore: (value: TipDraft) => void,
) {
  return leave?.register<TipDraft>({
    id,
    parent,
    current,
    snapshot: (value) => ({ ...value }),
    equal: (a, b) =>
      a.mode === b.mode &&
      (a.mode !== "part" ||
        JSON.stringify(amountKey(a.amount)) === JSON.stringify(amountKey(b.amount))),
    restore,
  });
}

export async function leavePaymentDraft(
  leave: LeaveCoordinator | undefined,
  draft: { id: object } | undefined,
  proceed: () => void | Promise<void>,
  signal?: AbortSignal,
) {
  if (leave && draft)
    return leave.request({ scopes: [draft.id], reason: "navigation", proceed, signal });
  await proceed();
  return "proceeded" as const;
}
