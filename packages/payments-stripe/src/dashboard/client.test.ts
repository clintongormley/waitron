import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createRequest, type FetchLike } from "@waitron/dashboard-kit";
import { StripePaymentsClient } from "./client.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it.each<[string, (client: StripePaymentsClient) => Promise<unknown>]>([
  [
    "connect",
    (client) => client.connect({ secretKey: "", webhookSecret: "", successUrl: "", cancelUrl: "" }),
  ],
  ["reader add", (client) => client.addReader({ name: "Bar", reference: "tmr_1" })],
])("gives up on %s at 260 seconds", async (_what, send) => {
  const errors: unknown[] = [];
  const fetchImpl: FetchLike = () => new Promise(() => {});
  void send(new StripePaymentsClient(createRequest({ fetchImpl }))).catch((error: unknown) =>
    errors.push(error),
  );

  await vi.advanceTimersByTimeAsync(259_000);
  expect(errors).toEqual([]);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(errors).toEqual([{ code: "connection.timed_out" }]);
});
