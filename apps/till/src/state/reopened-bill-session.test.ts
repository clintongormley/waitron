import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveConnectionFixture } from "../../test/live-connection.js";
import { ID, box, boxApi, resetBox } from "../till-app-reopen-own-screen.test-helpers.js";
import type { TillApi } from "../api/client.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { ReopenedBillSession } from "./reopened-bill-session.js";

beforeEach(() => {
  resetBox();
  vi.useFakeTimers();
});
let session: ReopenedBillSession | undefined;
let connection: ReturnType<typeof liveConnectionFixture>["connection"] | undefined;
afterEach(() => {
  session?.stop();
  connection?.stop();
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

it("keeps live news of a local edit quiet, then notices another device's next edit", async () => {
  const live = liveConnectionFixture();
  connection = live.connection;
  live.ready();
  let editing = true;
  session = new ReopenedBillSession(ID, boxApi() as unknown as TillApi, connection, {
    changed() {},
    left() {},
    editing: () => editing,
  });
  await settle();
  box.bill = { revision: 7 };
  live.change("working_orders");
  await settle();
  expect(session.bill?.bill.revision).toBe(7);
  expect(session.changedElsewhere).toBe(false);
  editing = false;
  box.bill = { revision: 8 };
  live.change("working_orders");
  await settle();
  expect(session.changedElsewhere).toBe(true);
});

it("reads every 5 seconds after a failed read until one succeeds, while the box's news is connected", async () => {
  const api = boxApi();
  const reads = api.getBillReopening!;
  const live = liveConnectionFixture();
  connection = live.connection;
  live.ready();
  session = new ReopenedBillSession(ID, api as unknown as TillApi, connection, {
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
});

it("says it is still reading, then that the box is not answering, when a first read hangs", async () => {
  const failed = () => Promise.reject(new TypeError("Failed to fetch"));
  const api = boxApi({
    findBillOptions: failed,
    getBillBalance: failed,
    getBillReopening: () => new Promise(() => {}),
  });
  const stages: unknown[] = [];
  const shown: ReopenedBillSession = new ReopenedBillSession(
    ID,
    api as unknown as TillApi,
    undefined,
    { changed: () => stages.push(shown.stage), left() {} },
  );
  session = shown;
  expect(shown.stage).toBe("quiet");
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
  expect(stages[0]).toBe("placeholder");
  expect(shown.stage).toBe("box-unreachable");
});
