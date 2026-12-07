import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveData } from "./live-data.js";
import { createRequest, type FetchLike } from "./request.js";

afterEach(() => vi.useRealTimers());

describe("observed resources", () => {
  it("tracks the resource interests of mounted observers", async () => {
    const data = new LiveData();
    const changed = vi.fn();
    const stop = data.subscribeToInterests(changed);
    const a = data.observe(
      { key: "a", dependencies: [{ type: "printers", id: "p1" }], read: async () => 1 },
      () => {},
    );
    expect(data.interests).toEqual([{ type: "printers", id: "p1" }]);
    expect(changed).toHaveBeenCalledOnce();
    a.unsubscribe();
    expect(data.interests).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
  });
  it("gives each watched identity's serialised form once, sorted", () => {
    const data = new LiveData();
    expect(data.interestKeys).toEqual([]);
    const a = data.observe(
      {
        key: "a",
        dependencies: [
          { type: "zones", id: "z1" },
          { type: "printers", id: "p1" },
        ],
        read: async () => 1,
      },
      () => {},
    );
    const b = data.observe(
      { key: "b", dependencies: [{ type: "printers", id: "p1" }], read: async () => 2 },
      () => {},
    );
    expect(data.interestKeys).toEqual([
      JSON.stringify({ type: "printers", id: "p1" }),
      JSON.stringify({ type: "zones", id: "z1" }),
    ]);
    expect(data.interests).toEqual([
      { type: "zones", id: "z1" },
      { type: "printers", id: "p1" },
    ]);
    a.unsubscribe();
    b.unsubscribe();
    expect(data.interestKeys).toEqual([]);
  });
  it("refreshes every display of a changed object through one shared read", async () => {
    const data = new LiveData();
    let pending = 0;
    const read = vi.fn(async () => ({ pending }));
    const spec = { key: "printer/p1", dependencies: [{ type: "printer", id: "p1" }], read };
    const left = vi.fn();
    const right = vi.fn();
    const a = data.observe(spec, left);
    const b = data.observe(spec, right);
    await vi.waitFor(() => expect(a.snapshot.value).toEqual({ pending: 0 }));
    expect(read).toHaveBeenCalledTimes(1);

    pending = 2;
    data.invalidate([{ type: "printer", id: "p1" }]);
    await vi.waitFor(() => expect(a.snapshot.value).toEqual({ pending: 2 }));
    expect(b.snapshot.value).toEqual({ pending: 2 });
    expect(read).toHaveBeenCalledTimes(2);
    expect(left).toHaveBeenCalled();
    expect(right).toHaveBeenCalled();
    a.unsubscribe();
    b.unsubscribe();
  });

  it("ignores unrelated objects but refreshes a collection when a new member appears", async () => {
    const data = new LiveData();
    const readObject = vi.fn(async () => "printer");
    const readCollection = vi.fn(async () => ["printer"]);
    const object = data.observe(
      { key: "printer/p1", dependencies: [{ type: "printer", id: "p1" }], read: readObject },
      () => {},
    );
    const collection = data.observe(
      { key: "printers", dependencies: [{ type: "printer" }], read: readCollection },
      () => {},
    );
    await vi.waitFor(() => expect(collection.snapshot.value).toEqual(["printer"]));
    data.invalidate([{ type: "printer", id: "p2" }]);
    await vi.waitFor(() => expect(readCollection).toHaveBeenCalledTimes(2));
    expect(readObject).toHaveBeenCalledTimes(1);
    object.unsubscribe();
    collection.unsubscribe();
  });

  it("remembers changes during a read and does not overlap requests", async () => {
    const data = new LiveData();
    let complete!: (value: number) => void;
    const read = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          complete = resolve;
        }),
    );
    const observed = data.observe(
      { key: "queue/p1", dependencies: [{ type: "print-queue", id: "p1" }], read },
      () => {},
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    data.invalidate([{ type: "print-queue", id: "p1" }]);
    data.invalidate([{ type: "print-queue", id: "p1" }]);
    expect(read).toHaveBeenCalledTimes(1);
    complete(1);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    complete(3);
    await vi.waitFor(() => expect(observed.snapshot.value).toBe(3));
    observed.unsubscribe();
  });

  it("releases the last observer and ignores its late result", async () => {
    const data = new LiveData();
    let complete!: (value: number) => void;
    const listener = vi.fn();
    const read = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          complete = resolve;
        }),
    );
    const observed = data.observe(
      { key: "printer/p1", dependencies: [{ type: "printer", id: "p1" }], read },
      listener,
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    observed.unsubscribe();
    listener.mockClear();
    complete(1);
    await Promise.resolve();
    data.invalidate([{ type: "printer", id: "p1" }]);
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps the last snapshot on failure and recovers on the next invalidation", async () => {
    const data = new LiveData();
    const read = vi
      .fn<() => Promise<number>>()
      .mockResolvedValueOnce(1)
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(2);
    const observed = data.observe(
      { key: "jobs", dependencies: [{ type: "print-job" }], read },
      () => {},
    );
    await vi.waitFor(() => expect(observed.snapshot.value).toBe(1));
    data.invalidate([{ type: "print-job" }]);
    await vi.waitFor(() => expect(observed.snapshot.error).toEqual({ code: "server.internal" }));
    expect(observed.snapshot.value).toBe(1);
    data.invalidate([{ type: "print-job" }]);
    await vi.waitFor(() => expect(observed.snapshot.value).toBe(2));
    expect(observed.snapshot.error).toBeUndefined();
    observed.unsubscribe();
  });

  it("fails a read the server never answers after 30 seconds and reads it again on reconnect", async () => {
    vi.useFakeTimers();
    const answers: Array<(response: Response) => void> = [];
    const fetchImpl = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise<Response>((resolve, reject) => {
          answers.push(resolve);
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
    const request = createRequest({ fetchImpl });
    const data = new LiveData();
    const observed = data.observe(
      {
        key: "staff",
        dependencies: [{ type: "staff" }],
        read: () => request<number[]>("/management-api/staff", "GET"),
      },
      () => {},
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // The live connection reopens while the first read is still waiting for an answer.
    data.refresh();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(observed.snapshot.loading).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(observed.snapshot.error).toEqual({ code: "connection.timed_out" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    answers[1]!(new Response("[1,2]", { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(observed.snapshot).toEqual({
      value: [1, 2],
      error: undefined,
      loading: false,
      status: "ready",
    });
    observed.unsubscribe();
  });

  it("refreshes active queries after reconnecting, preserving their filters", async () => {
    const data = new LiveData();
    const read = vi.fn(async () => ({ status: "failed", limit: 20 }));
    const observed = data.observe(
      { key: "jobs?status=failed&limit=20", dependencies: [{ type: "print-job" }], read },
      () => {},
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    data.refresh();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(observed.snapshot.value).toEqual({ status: "failed", limit: 20 });
    observed.unsubscribe();
  });

  it("clears session-owned snapshots and prevents pending work from repopulating them", async () => {
    const data = new LiveData();
    const listener = vi.fn();
    const observed = data.observe(
      { key: "jobs", dependencies: [{ type: "print-job" }], read: async () => ["private job"] },
      listener,
    );
    await vi.waitFor(() => expect(observed.snapshot.value).toEqual(["private job"]));
    data.clear();
    expect(observed.snapshot.value).toBeUndefined();
    data.invalidate([{ type: "print-job" }]);
    await Promise.resolve();
    expect(observed.snapshot.value).toBeUndefined();
    observed.unsubscribe();
  });

  it("keeps a cleared snapshot empty when a read in flight at the clear fails", async () => {
    const data = new LiveData();
    let fail!: (error: unknown) => void;
    const observed = data.observe(
      {
        key: "jobs",
        dependencies: [{ type: "print-job" }],
        read: () =>
          new Promise<never>((_, reject) => {
            fail = reject;
          }),
      },
      () => {},
    );
    await vi.waitFor(() => expect(observed.snapshot.loading).toBe(true));
    data.clear();
    fail({ code: "server.internal" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(observed.snapshot).toEqual({
      value: undefined,
      error: undefined,
      loading: false,
      status: "pending",
    });
    observed.unsubscribe();
  });

  it("can refresh a time-dependent query on a timer and stops when detached", async () => {
    vi.useFakeTimers();
    const data = new LiveData();
    const read = vi.fn(async () => Date.now());
    const observed = data.observe(
      { key: "overdue", dependencies: [{ type: "order" }], read, refreshMs: 30_000 },
      () => {},
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(read).toHaveBeenCalledTimes(2);
    observed.unsubscribe();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("quiets only the timer of an opted-in query while connected and resumes it while down", async () => {
    vi.useFakeTimers();
    const data = new LiveData();
    let value = 1;
    const observed = data.observe(
      {
        key: "printers",
        dependencies: [{ type: "printers" }],
        refreshMs: 1000,
        quietWhileConnected: true,
        read: async () => value++,
      },
      () => {},
    );
    try {
      await vi.advanceTimersByTimeAsync(1000);
      expect(observed.snapshot.value).toBe(2);
      data.setConnected(true);
      await vi.advanceTimersByTimeAsync(3000);
      expect(observed.snapshot.value).toBe(2);
      data.invalidate([{ type: "printers" }]);
      await vi.advanceTimersByTimeAsync(0);
      expect(observed.snapshot.value).toBe(3);
      data.setConnected(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(observed.snapshot.value).toBe(4);
    } finally {
      observed.unsubscribe();
    }
  });

  it("says whether the live stream is connected", () => {
    const data = new LiveData();
    expect(data.connected).toBe(false);
    data.setConnected(true);
    expect(data.connected).toBe(true);
    data.setConnected(false);
    expect(data.connected).toBe(false);
  });

  it.each([undefined, false])(
    "keeps an unmarked timer running when connected (%s)",
    async (mark) => {
      vi.useFakeTimers();
      const data = new LiveData();
      let value = 1;
      const observed = data.observe(
        {
          key: "overdue",
          dependencies: [{ type: "orders" }],
          refreshMs: 1000,
          ...(mark === undefined ? {} : { quietWhileConnected: mark }),
          read: async () => value++,
        },
        () => {},
      );
      try {
        await vi.advanceTimersByTimeAsync(0);
        data.setConnected(true);
        await vi.advanceTimersByTimeAsync(1000);
        expect(observed.snapshot.value).toBe(2);
        data.setConnected(false);
        await vi.advanceTimersByTimeAsync(1000);
        expect(observed.snapshot.value).toBe(3);
      } finally {
        observed.unsubscribe();
      }
    },
  );
});

describe("settled", () => {
  function controlled() {
    const answers: { resolve: (value: number) => void; reject: (error: unknown) => void }[] = [];
    const read = vi.fn(
      () =>
        new Promise<number>((resolve, reject) => {
          answers.push({ resolve, reject });
        }),
    );
    return { read, answers };
  }
  const track = (promise: Promise<void>) => {
    const state = { done: false };
    void promise.then(() => {
      state.done = true;
    });
    return state;
  };

  it("settles once the read an invalidation asked for has delivered, after a read already in flight", async () => {
    const data = new LiveData();
    const { read, answers } = controlled();
    const seen: unknown[] = [];
    const observed = data.observe(
      { key: "queue", dependencies: [{ type: "time_entries" }], read },
      () => seen.push(observed.snapshot.value),
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    data.invalidate([{ type: "time_entries" }]);
    const settled = data.settled(["queue"]);
    const state = track(settled);
    answers[0]!.resolve(1);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(state.done).toBe(false);
    answers[1]!.resolve(2);
    await settled;
    expect(seen.at(-1)).toBe(2);
    observed.unsubscribe();
  });

  it("waits for the invalidated read that has already started until it answers", async () => {
    const data = new LiveData();
    const { read, answers } = controlled();
    const observed = data.observe(
      { key: "queue", dependencies: [{ type: "time_entries" }], read },
      () => {},
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    answers[0]!.resolve(1);
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    data.invalidate([{ type: "time_entries" }]);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    const state = track(data.settled(["queue"]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state.done).toBe(false);
    answers[1]!.resolve(2);
    await vi.waitFor(() => expect(state.done).toBe(true));
    expect(observed.snapshot.value).toBe(2);
    observed.unsubscribe();
  });

  it("settles when the read fails, and at once when nothing is due or the key is unknown", async () => {
    const data = new LiveData();
    const { read, answers } = controlled();
    const observed = data.observe(
      { key: "day", dependencies: [{ type: "time_entries" }], read },
      () => {},
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    answers[0]!.resolve(1);
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    await data.settled(["day", "unknown"]);
    await data.settled([]);
    data.invalidate([{ type: "time_entries" }]);
    const settled = data.settled(["day"]);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    answers[1]!.reject(new Error("offline"));
    await settled;
    expect(observed.snapshot.status).toBe("error");
    observed.unsubscribe();
  });

  it("does not settle while a paused read waits", async () => {
    const data = new LiveData();
    const { read, answers } = controlled();
    const observed = data.observe(
      { key: "hours", dependencies: [{ type: "persons" }], read },
      () => {},
    );
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    answers[0]!.resolve(1);
    await vi.waitFor(() => expect(observed.snapshot.status).toBe("ready"));
    data.pause();
    data.invalidate([{ type: "persons" }]);
    const state = track(data.settled(["hours"]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.done).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
    observed.unsubscribe();
    await vi.waitFor(() => expect(state.done).toBe(true));
  });

  it("settles when the last observer leaves or the data is cleared", async () => {
    const data = new LiveData();
    const first = controlled();
    const second = controlled();
    const a = data.observe({ key: "a", dependencies: [], read: first.read }, () => {});
    data.observe({ key: "b", dependencies: [], read: second.read }, () => {});
    const left = data.settled(["a"]);
    const cleared = data.settled(["b"]);
    a.unsubscribe();
    await left;
    data.clear();
    await cleared;
    first.answers[0]?.resolve(1);
    second.answers[0]?.resolve(1);
  });
});
