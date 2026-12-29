import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveConnectionFixture } from "../../test/live-connection.js";
import { ID, boxApi, resetBox } from "../till-app-reopen-own-screen.test-helpers.js";
import type { TillApi } from "../api/client.js";
import { ReopenedBillSession } from "./reopened-bill-session.js";

beforeEach(() => {
  resetBox();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);

it("reads every 5 seconds after a failed read until one succeeds, while the box's news is connected", async () => {
  const api = boxApi();
  const reads = api.getBillReopening!;
  const live = liveConnectionFixture();
  live.ready();
  const session = new ReopenedBillSession(ID, api as unknown as TillApi, live.connection, {
    changed() {},
    left() {},
  });
  await settle();
  reads.mockClear();
  await vi.advanceTimersByTimeAsync(20_000);
  live.keepalive();
  expect(reads).not.toHaveBeenCalled();

  reads.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  reads.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  live.change("working_orders");
  await settle();
  expect(reads).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(reads).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(reads).toHaveBeenCalledTimes(3);
  live.keepalive();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(reads).toHaveBeenCalledTimes(3);

  session.stop();
  live.connection.stop();
});
