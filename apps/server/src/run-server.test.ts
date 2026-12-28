import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UPGRADE_STOP_FILE } from "@waitron/store";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { installShutdownHandlers, type ShutdownDeps } from "./run-server.js";

it("publishes the first shutdown time before restart preparation and retains it for late subscribers", async () => {
  vi.resetModules();
  const fresh = await import("./run-server.js");
  const handlers = new Map<string, () => void>();
  const preparation: number[] = [];
  const order: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((done) => {
    release = done;
  });
  fresh.restartProcess();
  const notification = fresh.whenShutdownStarts();
  const clock = vi.spyOn(performance, "now").mockImplementation(() => {
    order.push("published");
    return 123;
  });
  try {
    fresh.installShutdownHandlers(
      {
        beforeRestart: async () => {
          order.push("preparation");
          preparation.push(await notification);
          await held;
        },
        close: async () => {},
      },
      {
        on: (signal, handler) => {
          handlers.set(signal, handler);
        },
        write: (_line, done) => done(),
        exit: () => {},
        now: () => new Date(),
        setTimer: () => ({ cancel: () => {} }),
      },
    );
    expect(await notification).toBe(123);
    expect(order).toEqual(["published", "preparation"]);
    clock.mockReturnValue(456);
    handlers.get("SIGINT")!();
    expect(await fresh.whenShutdownStarts()).toBe(123);
    expect(preparation).toEqual([123]);
  } finally {
    release();
    clock.mockRestore();
  }
});

function harness(closeImpl: () => Promise<void>, markRestart?: () => Promise<void>) {
  const handlers = new Map<string, () => void>();
  const exit = vi.fn();
  const written: string[] = [];
  installShutdownHandlers(
    { close: closeImpl, markRestart },
    {
      on: (sig, fn) => void handlers.set(sig, fn),
      write: (line, done) => {
        written.push(line);
        done();
      },
      exit,
      now: () => new Date("2026-09-08T00:00:00Z"),
    },
  );
  return { handlers, exit, written };
}

describe("installShutdownHandlers", () => {
  it("closes and exits 0 on SIGTERM", async () => {
    const h = harness(() => Promise.resolve());
    h.handlers.get("SIGTERM")!();
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledWith(0));
  });

  it("records restart before closing, even when two different signals arrive", async () => {
    const order: string[] = [];
    const h = harness(
      async () => void order.push("closed"),
      async () => void order.push("marked"),
    );
    h.handlers.get("SIGTERM")!();
    h.handlers.get("SIGINT")!();
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledWith(0));
    expect(order).toEqual(["marked", "closed"]);
  });

  it("logs a failed restart mark and still closes", async () => {
    const close = vi.fn(async () => {});
    const h = harness(close, async () => {
      throw new Error("disk refused the write");
    });
    h.handlers.get("SIGTERM")!();
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledWith(0));
    expect(close).toHaveBeenCalledOnce();
    expect(h.written.join("")).toContain("server.stop_mark_failed");
  });

  it("logs a classified code and exits 1 when close rejects", async () => {
    const h = harness(() => Promise.reject(new Error("pool end failed")));
    h.handlers.get("SIGTERM")!();
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledWith(1));
    expect(h.written.join("")).toContain("server.shutdown_failed");
    // The caught value's own message must not reach the sink.
    expect(h.written.join("")).not.toContain("pool end failed");
  });

  it("a second signal of a DIFFERENT name does not start a second shutdown", async () => {
    const close = vi.fn(() => Promise.resolve());
    const h = harness(close);
    h.handlers.get("SIGTERM")!();
    h.handlers.get("SIGINT")!();
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledWith(0));
    expect(close).toHaveBeenCalledTimes(1);
  });

  // A box restarts by SIGTERM → shutdown → exit → Docker restart, so a hung close() must still exit.
  it("forces exit when close() hangs past the shutdown deadline", () => {
    let fire: (() => void) | undefined;
    const exit = vi.fn();
    const written: string[] = [];
    const handlers = new Map<string, () => void>();
    installShutdownHandlers(
      { close: () => new Promise<void>(() => {}) }, // never resolves
      {
        on: (sig, fn) => void handlers.set(sig, fn),
        write: (line, done) => {
          written.push(line);
          done();
        },
        exit,
        now: () => new Date("2026-09-08T00:00:00Z"),
        setTimer: (_ms, fn) => {
          fire = fn;
          return { cancel: () => {} };
        },
      },
    );
    handlers.get("SIGTERM")!();
    expect(exit).not.toHaveBeenCalled(); // still waiting on close()
    fire!(); // the deadline elapses
    expect(exit).toHaveBeenCalledWith(0);
    expect(written.join("")).toContain("server.shutdown_timeout");
  });

  // The deadline's exit must not depend on the log write completing.
  it("forces exit even when the shutdown-timeout log write never completes", () => {
    let fire: (() => void) | undefined;
    const exit = vi.fn();
    const handlers = new Map<string, () => void>();
    installShutdownHandlers(
      { close: () => new Promise<void>(() => {}) },
      {
        on: (sig, fn) => void handlers.set(sig, fn),
        write: () => {
          /* never calls done — models a stalled pipe */
        },
        exit,
        now: () => new Date("2026-09-08T00:00:00Z"),
        setTimer: (_ms, fn) => {
          fire = fn;
          return { cancel: () => {} };
        },
      },
    );
    handlers.get("SIGTERM")!();
    fire!();
    expect(exit).toHaveBeenCalledWith(0);
  });

  function rejectingHarness(completeWrites: boolean) {
    let fire: (() => void) | undefined;
    const exit = vi.fn();
    const written: string[] = [];
    const pendingWrites: (() => void)[] = [];
    const handlers = new Map<string, () => void>();
    installShutdownHandlers(
      { close: () => Promise.reject(new Error("pool end failed")) },
      {
        on: (sig, fn) => void handlers.set(sig, fn),
        write: (line, done) => {
          written.push(line);
          if (completeWrites) done();
          else pendingWrites.push(done);
        },
        exit,
        now: () => new Date("2026-09-08T00:00:00Z"),
        setTimer: (_ms, fn) => {
          fire = fn;
          return { cancel: () => {} };
        },
      },
    );
    handlers.get("SIGTERM")!();
    return { fire: () => fire!(), exit, written, pendingWrites };
  }

  it("still exits 1 at the deadline when close rejects and the failure log write never completes", async () => {
    const h = rejectingHarness(false);
    await vi.waitFor(() => expect(h.written.join("")).toContain("server.shutdown_failed"));
    expect(h.exit).not.toHaveBeenCalled(); // waiting on the stalled write
    h.fire();
    expect(h.exit).toHaveBeenCalledTimes(1);
    expect(h.exit).toHaveBeenCalledWith(1);
  });

  it("exits 1 exactly once from the write callback when close rejects, even if the deadline fires later", async () => {
    const h = rejectingHarness(true);
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledWith(1));
    h.fire(); // a deadline firing after the exit must not exit again
    expect(h.exit).toHaveBeenCalledTimes(1);
    expect(h.written.join("")).not.toContain("server.shutdown_timeout");
  });

  it("a close() resolving after the deadline already exited does not exit again", async () => {
    let fire: (() => void) | undefined;
    let resolveClose: (() => void) | undefined;
    const exit = vi.fn();
    const handlers = new Map<string, () => void>();
    installShutdownHandlers(
      { close: () => new Promise<void>((resolve) => (resolveClose = resolve)) },
      {
        on: (sig, fn) => void handlers.set(sig, fn),
        write: (_line, done) => done(),
        exit,
        now: () => new Date("2026-09-08T00:00:00Z"),
        setTimer: (_ms, fn) => {
          fire = fn;
          return { cancel: () => {} };
        },
      },
    );
    handlers.get("SIGTERM")!();
    fire!();
    resolveClose!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("a stalled failure-log write completing after the deadline's exit does not exit again", async () => {
    const h = rejectingHarness(false);
    await vi.waitFor(() => expect(h.written.join("")).toContain("server.shutdown_failed"));
    h.fire();
    expect(h.exit).toHaveBeenCalledWith(1);
    for (const done of h.pendingWrites) done();
    expect(h.exit).toHaveBeenCalledTimes(1);
    expect(h.exit).toHaveBeenCalledWith(1);
    // close() already failed, so the deadline exits without also logging a timeout.
    expect(h.written.join("")).not.toContain("server.shutdown_timeout");
  });

  it("a rejection arriving after the deadline already exited neither logs nor exits again", async () => {
    let fire: (() => void) | undefined;
    let rejectClose: ((e: Error) => void) | undefined;
    const exit = vi.fn();
    const written: string[] = [];
    const handlers = new Map<string, () => void>();
    installShutdownHandlers(
      { close: () => new Promise<void>((_resolve, reject) => (rejectClose = reject)) },
      {
        on: (sig, fn) => void handlers.set(sig, fn),
        write: (line, done) => {
          written.push(line);
          done();
        },
        exit,
        now: () => new Date("2026-09-08T00:00:00Z"),
        setTimer: (_ms, fn) => {
          fire = fn;
          return { cancel: () => {} };
        },
      },
    );
    handlers.get("SIGTERM")!();
    fire!();
    rejectClose!(new Error("pool end failed"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(written.join("")).not.toContain("server.shutdown_failed");
  });

  it("cancels the deadline when close() resolves cleanly (no forced exit)", async () => {
    let cancelled = false;
    const exit = vi.fn();
    const handlers = new Map<string, () => void>();
    installShutdownHandlers(
      { close: () => Promise.resolve() },
      {
        on: (sig, fn) => void handlers.set(sig, fn),
        write: (_line, done) => done(),
        exit,
        now: () => new Date("2026-09-08T00:00:00Z"),
        setTimer: () => ({
          cancel: () => {
            cancelled = true;
          },
        }),
      },
    );
    handlers.get("SIGTERM")!();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(cancelled).toBe(true);
  });
});

const written = (at: string) => JSON.stringify({ writtenAt: at });
it.each([
  ["a file written now", written("2026-12-28T03:00:00.000Z"), 25_000],
  ["a file written 59.999 s ago", written("2026-12-28T02:59:00.001Z"), 25_000],
  ["no file", undefined, 8000],
  ["a file written 60 s ago", written("2026-12-28T02:59:00.000Z"), 8000],
  ["a file dated in the future", written("2026-12-28T03:00:00.001Z"), 8000],
  ["a file written before this process started", written("2026-12-28T02:59:50.000Z"), 8000, 9],
  ["a file cut short", '{"writtenAt":"2026-', 8000],
  ["a file without a time", "{}", 8000],
])("with %s, gives itself the right time to close", async (_, content, limit, up = 3600) => {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-upgrade-stop-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  if (content !== undefined) await writeFile(join(stateDir, UPGRADE_STOP_FILE), content);
  const handlers = new Map<string, () => void>();
  const lines: string[] = [];
  const setTimer = vi.fn<NonNullable<ShutdownDeps["setTimer"]>>(() => ({ cancel: () => {} }));
  installShutdownHandlers(
    { stateDir, close: () => new Promise<void>(() => {}) },
    {
      on: (signal, handler) => void handlers.set(signal, handler),
      write: (line) => void lines.push(line),
      exit: () => {},
      now: () => new Date("2026-12-28T03:00:00.000Z"),
      uptime: () => up,
      setTimer,
    },
  );
  handlers.get("SIGTERM")!();
  expect(setTimer).toHaveBeenCalledExactlyOnceWith(limit, expect.any(Function));
  setTimer.mock.calls[0]![1]();
  const line = { event: "server.shutdown_timeout", deadlineMs: limit };
  expect(JSON.parse(lines[0]!)).toMatchObject(line);
});

it("publishes completion only after close resolves, and waits for its output before exiting", async () => {
  const handlers = new Map<string, () => void>();
  let resolveClose!: () => void;
  let completeWrite!: () => void;
  let cancelled = false;
  const written: string[] = [];
  const exit = vi.fn();
  installShutdownHandlers(
    {
      close: () =>
        new Promise<void>((resolve) => {
          resolveClose = resolve;
        }),
    },
    {
      on: (signal, handler) => void handlers.set(signal, handler),
      write: (line, done) => {
        written.push(line);
        completeWrite = done;
      },
      exit,
      now: () => new Date("2026-11-12T04:22:00Z"),
      setTimer: () => ({
        cancel: () => {
          cancelled = true;
        },
      }),
    },
  );
  handlers.get("SIGTERM")!();
  expect(written).toEqual([]);
  resolveClose();
  await new Promise((resolve) => setImmediate(resolve));
  expect(written.map((line) => JSON.parse(line).event)).toEqual(["server.shutdown_complete"]);
  expect(exit).not.toHaveBeenCalled();
  expect(cancelled).toBe(false);
  completeWrite();
  expect(cancelled).toBe(true);
  expect(exit).toHaveBeenCalledExactlyOnceWith(0);
});
