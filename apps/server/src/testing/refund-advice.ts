/** `value` with every `refundNeeds` left out, as a payment's replay answers it: the replay reads no
 * clock, so its balance names no refund advice (`readBillBalance`, `src/bill-balance.ts`). */
export function withoutRefundNeeds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutRefundNeeds) as T;
  if (
    value === null ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "refundNeeds")
      .map(([key, inner]) => [key, withoutRefundNeeds(inner)]),
  ) as T;
}
