import type { TableSignal } from "@waitron/shared";

export function noOrderWarning(
  dueAt = "2000-01-01T00:00:00.000Z",
): Extract<TableSignal, { kind: "no_order_yet" }> {
  return { kind: "no_order_yet", dueAt };
}

export function quietWarning(
  dueAt = "2000-01-01T00:00:00.000Z",
): Extract<TableSignal, { kind: "quiet_table" }> {
  return { kind: "quiet_table", dueAt };
}

type ToCorrect = Extract<TableSignal, { kind: "to_correct" }>;

/** Bill `wo-2`'s receipt to correct, reopened long ago by Alex. */
export function toCorrect(over: Partial<ToCorrect> = {}): ToCorrect {
  return {
    kind: "to_correct",
    billId: "wo-2",
    document: "receipt",
    reopenedBy: "p-alex",
    reopenedAt: "2000-01-01T00:00:00.000Z",
    ...over,
  };
}
