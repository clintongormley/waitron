/** `answer` as any answer but the one to the request that filed its corrections says it: the box
 * records no device a filing delivered through, so each `receiptPrint` names no device. */
export function asLaterRead<T>(answer: T): T {
  return JSON.parse(JSON.stringify(answer), (key: string, value: unknown) =>
    key === "receiptPrint" ? { ...(value as object), thisDevice: false } : value,
  ) as T;
}
