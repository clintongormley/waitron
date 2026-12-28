export type OrderStart = "table" | "counter";

export function effectiveOrderStart(zone: OrderStart | null | undefined): OrderStart {
  return zone ?? "table";
}
