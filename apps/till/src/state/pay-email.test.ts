import { expect, it, vi } from "vitest";
import { stalledRead } from "../../test/stalled-read.js";
import { TillApi } from "../api/client.js";
import { sendReceiptEmail } from "./pay-email.js";

it("reuses the receipt key exactly once after a silent box", async () => {
  vi.useFakeTimers();
  try {
    const send = vi.fn((_url: unknown, init?: RequestInit) => stalledRead(init?.signal));
    const result = sendReceiptEmail(new TillApi("", send), "wo", "a@example.org").catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(50_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      "/api/sales/wo/deliveries",
      "/api/sales/wo/deliveries",
    ]);
    const [first, second] = send.mock.calls.map(
      ([, init]) => JSON.parse(String(init?.body)) as { requestKey: string },
    );
    expect(first?.requestKey).toBeTruthy();
    expect(second).toEqual(first);
    expect(await result).toBeInstanceOf(TypeError);
  } finally {
    vi.useRealTimers();
  }
});
