import type { LeaveCoordinator } from "@waitron/ui";
import type { AllocationPreview, OutsideCardDetails } from "../api/payments-api.js";
import { typedMoney } from "../state/bill-payment.js";
import type { PayChild } from "../till-history-steps.js";
import type { PayWay } from "./bill-pay-dialog.js";
import type { Method } from "./bill-pay-refusal-field.js";
import { outsideCardValues } from "./outside-card.js";
import { PEOPLE } from "./share-pay.js";

export interface PaymentDraft {
  way: PayWay;
  picks: [number, number][];
  amount: string;
  people: string;
  method: Method;
  tendered: string;
  cardTip: string;
  externalRef: string;
  otherCardMachineId?: string;
  outside: OutsideCardDetails;
}

function amountKey(value: string): string | { invalid: string } {
  return typedMoney(value) ?? { invalid: value };
}

export function comparablePayment(
  value: PaymentDraft,
  tipsEnabled: boolean,
  keyed: boolean,
  sumUpConnected: boolean,
  tipBesideCash: boolean,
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
      ? {
          tendered: amountKey(value.tendered),
          // Pay's own Charge and Cash buttons show the card tip whichever method Pay holds.
          tip: tipBesideCash ? amountKey(value.cardTip) : null,
        }
      : {
          tip: tipsEnabled ? amountKey(value.cardTip) : null,
          card: keyed
            ? {
                reference: value.externalRef.trim(),
                otherCardMachineId: value.otherCardMachineId,
                ...outsideCardValues(value.outside, sumUpConnected),
              }
            : null,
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

export const previewBlocksBack = (preview: AllocationPreview | null, phase: PayChild): boolean =>
  preview !== null && phase !== "confirm" && phase !== "qr" && phase !== "refund-acknowledgment";

export async function leavePaymentDraft(
  leave: LeaveCoordinator | undefined,
  draft: { id: object } | undefined,
  proceed: () => void | Promise<void>,
  signal?: AbortSignal,
): ReturnType<LeaveCoordinator["request"]> {
  if (leave && draft)
    return leave.request({ scopes: [draft.id], reason: "navigation", proceed, signal });
  await proceed();
  return "proceeded" as const;
}
