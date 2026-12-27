import { describe, expect, it, vi } from "vitest";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { BillBalance } from "../api/payments-api.js";
import { CounterBillBalanceRead } from "./counter-overpaid.js";
import { TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";

const row = (outstanding: string, id = "wo-1") => ({ id, outstanding }) as HeldOrderSummary;
const balance = (overpaid: string, workingOrderId = "wo-1") =>
  ({ workingOrderId, overpaid }) as BillBalance;

describe("CounterBillBalanceRead", () => {
  it("reads nothing without a retrieved order with payments", () => {
    const read = vi.fn();
    const counter = new CounterBillBalanceRead(read, () => {});

    expect(counter.balanceFor(undefined)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["25.00", "0.00", "-5.00"])(
    "reads the balance once for each held-list row with %s outstanding, and again when refreshed",
    async (outstanding) => {
      const read = vi.fn(async () => balance("7.00"));
      const answered = vi.fn();
      const counter = new CounterBillBalanceRead(read, answered);
      const listed = row(outstanding);

      expect(counter.balanceFor(listed)).toBeUndefined();
      await vi.waitFor(() => expect(answered).toHaveBeenCalledOnce());
      expect(counter.balanceFor(listed)).toEqual(balance("7.00"));
      expect(read).toHaveBeenCalledExactlyOnceWith("wo-1", expect.any(AbortSignal));

      expect(counter.balanceFor(row(outstanding))).toBeUndefined();
      expect(counter.paymentHistory).toBeUndefined();
      expect(read).toHaveBeenCalledTimes(2);
    },
  );

  it.each([undefined, row("2.00", "wo-2")])("clears history for %j", (next) => {
    const reader = new CounterBillBalanceRead(async (id) => balance("2.00", id), vi.fn());
    const first = row("5.00");
    reader.balanceFor(first, balance("5.00"));
    reader.refresh("dishes");
    reader.balanceFor(first);
    expect(reader.paymentHistory?.workingOrderId).toBe(first.id);
    reader.refresh("dishes");
    reader.balanceFor(first);
    expect(reader.paymentHistory?.workingOrderId).toBe(first.id);
    reader.balanceFor(next);
    expect(reader.paymentHistory).toBeUndefined();
  });

  it("answers null once the read fails", async () => {
    const answered = vi.fn();
    const counter = new CounterBillBalanceRead(() => Promise.reject(new Error("down")), answered);
    const listed = row("-5.00");

    counter.balanceFor(listed);
    await vi.waitFor(() => expect(answered).toHaveBeenCalledOnce());

    expect(counter.balanceFor(listed)).toBeNull();
    counter.retry();
    expect(counter.restOf(listed)).toBe("-5.00");
    counter.refresh();
    expect(counter.restOf(listed)).toBeUndefined();
  });

  it("gives up on a read with no answer at a request's time limit, as a failed read", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const read = vi.fn(
        (_billId: string, signal: AbortSignal) =>
          new Promise<BillBalance>((_resolve, reject) =>
            signal.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      const answered = vi.fn();
      const counter = new CounterBillBalanceRead(read, answered);
      const listed = row("-5.00");

      expect(counter.balanceFor(listed)).toBeUndefined();
      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      expect(answered).not.toHaveBeenCalled();
      expect(counter.balanceFor(listed)).toBeUndefined();

      await vi.advanceTimersByTimeAsync(1);
      expect(answered).toHaveBeenCalledOnce();
      expect(counter.balanceFor(listed)).toBeNull();
      expect(read).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers null when the response belongs to a different bill", async () => {
    const answered = vi.fn();
    const counter = new CounterBillBalanceRead(async () => balance("7.00", "other"), answered);
    const listed = row("-5.00");

    counter.balanceFor(listed);
    await vi.waitFor(() => expect(answered).toHaveBeenCalledOnce());

    expect(counter.balanceFor(listed)).toBeNull();
  });

  it.each(["another bill", "a save of the same bill"])(
    "drops the old answer after %s",
    async (reason) => {
      const listed = row("-5.00");
      const later = reason === "another bill" ? row("-2.00", "wo-2") : listed;
      let release!: (value: BillBalance) => void;
      const read = vi
        .fn<(billId: string) => Promise<BillBalance>>()
        .mockReturnValueOnce(new Promise((resolve) => (release = resolve)))
        .mockResolvedValue(balance("2.00", later.id));
      const answered = vi.fn();
      const counter = new CounterBillBalanceRead(read, answered);

      counter.balanceFor(listed);
      if (later === listed) {
        counter.refresh();
        answered.mockClear();
      }
      expect(counter.balanceFor(later)).toBeUndefined();
      await vi.waitFor(() => expect(answered).toHaveBeenCalledOnce());
      release(balance("5.00"));
      await Promise.resolve();

      expect(answered).toHaveBeenCalledOnce();
      expect(counter.balanceFor(later)).toEqual(balance("2.00", later.id));
    },
  );

  it("keeps Pay's newer balance when the opening read answers late", async () => {
    let resolve!: (balance: BillBalance) => void;
    const opening = new Promise<BillBalance>((done) => (resolve = done));
    const reader = new CounterBillBalanceRead(() => opening, vi.fn());
    const visit = { id: "wo-1" };
    reader.balanceFor(visit);
    const fresh = balance("2.00");
    expect(reader.balanceFor(visit, fresh)).toBe(fresh);
    resolve(balance("5.00"));
    await opening;
    expect(reader.balanceFor(visit)).toBe(fresh);
  });
});
