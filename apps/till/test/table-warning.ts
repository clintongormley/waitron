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
