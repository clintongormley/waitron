import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionActivity } from "./session-activity.js";

function fakeWakeLock() {
  const released: boolean[] = [];
  const sentinel = {
    released: false,
    release: vi.fn(async () => {
      released.push(true);
    }),
  };
  return { request: vi.fn(async () => sentinel), sentinel, released };
}

describe("SessionActivity", () => {
  it("acquires the wake lock while a session device is logged in, releases on logout", async () => {
    const wl = fakeWakeLock();
    const sa = new SessionActivity({
      wakeLock: wl as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await sa.start();
    expect(wl.request).toHaveBeenCalledTimes(1);
    sa.configure({ loggedIn: false, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await Promise.resolve();
    expect(wl.sentinel.release).toHaveBeenCalled();
  });

  it("signs out an idle till after 300 seconds", () => {
    let fn: (() => void) | undefined;
    let now = 0;
    const timers = {
      setTimer: (f: () => void) => {
        fn = f;
        return 1;
      },
      clearTimer: () => {
        fn = undefined;
      },
      now: () => now,
    };
    const onIdle = vi.fn();
    const sa = new SessionActivity({
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) } as never,
      ...timers,
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle });
    void sa.start();
    now = 300_000 - 1;
    fn?.();
    expect(onIdle).not.toHaveBeenCalled();
    now += 1;
    fn?.();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("never arms an idle timer on a kitchen screen, even when told someone is signed in", async () => {
    const setTimer = vi.fn(() => 1);
    const onIdle = vi.fn();
    const wl = fakeWakeLock();
    const sa = new SessionActivity({
      wakeLock: wl as never,
      now: () => 0,
      setTimer,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "kds_station", timeoutSeconds: 300, onIdle });
    await sa.start();
    sa.noteInteraction();
    expect(setTimer).not.toHaveBeenCalled();
    expect(onIdle).not.toHaveBeenCalled();
    expect(wl.request).toHaveBeenCalledTimes(1);
  });

  it("noteInteraction() resets the idle countdown", () => {
    let fn: (() => void) | undefined;
    let now = 0;
    const timers = {
      setTimer: (f: () => void) => {
        fn = f;
        return 1;
      },
      clearTimer: () => {},
      now: () => now,
    };
    const onIdle = vi.fn();
    const sa = new SessionActivity({
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) } as never,
      ...timers,
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle });
    sa.start();
    // Interaction at 200s pushes the deadline out to 500s.
    now = 200_000;
    sa.noteInteraction();
    // The original 300s mark arrives — but the reset moved the deadline, so no logout yet.
    now = 300_000;
    fn?.();
    expect(onIdle).not.toHaveBeenCalled();
    now = 500_000;
    fn?.();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("a signed-out kitchen display holds the wake lock while active", async () => {
    const wl = fakeWakeLock();
    const sa = new SessionActivity({
      wakeLock: wl as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: false, kind: "kds_station", timeoutSeconds: null, onIdle: () => {} });
    await sa.start();
    expect(wl.request).toHaveBeenCalledTimes(1);
  });

  it("stop() releases the wake lock and cancels the idle timer", async () => {
    const wl = fakeWakeLock();
    const cleared: number[] = [];
    const sa = new SessionActivity({
      wakeLock: wl as never,
      now: () => 0,
      setTimer: () => 7,
      clearTimer: (h) => cleared.push(h),
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle: () => {} });
    await sa.start();
    await sa.stop();
    expect(wl.sentinel.release).toHaveBeenCalled();
    expect(cleared).toContain(7);
  });

  it("starts and stops cleanly on the browser's own Wake Lock API when none is injected", async () => {
    const sa = new SessionActivity({
      wakeLock: undefined,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await expect(sa.start()).resolves.toBeUndefined();
    await expect(sa.stop()).resolves.toBeUndefined();
  });

  it("swallows a wake-lock request that rejects (hidden tab / policy) — never fatal", async () => {
    const request = vi.fn(async () => {
      throw new Error("NotAllowedError");
    });
    const onIdle = vi.fn();
    const sa = new SessionActivity({
      wakeLock: { request } as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle });
    await expect(sa.start()).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
    await expect(sa.stop()).resolves.toBeUndefined();
  });

  it("swallows a sentinel release that rejects", async () => {
    const sentinel = {
      released: false,
      release: vi.fn(async () => {
        throw new Error("release failed");
      }),
    };
    const sa = new SessionActivity({
      wakeLock: { request: async () => sentinel } as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await sa.start();
    await expect(sa.stop()).resolves.toBeUndefined();
    expect(sentinel.release).toHaveBeenCalled();
  });

  it("reacquire() re-requests the wake lock after the browser dropped it on hide", async () => {
    const wl = fakeWakeLock();
    const sa = new SessionActivity({
      wakeLock: wl as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await sa.start();
    expect(wl.request).toHaveBeenCalledTimes(1);
    // The browser released the sentinel when the tab hid.
    wl.sentinel.released = true;
    sa.reacquire();
    await Promise.resolve();
    expect(wl.request).toHaveBeenCalledTimes(2);
  });

  it("releases a wake lock whose request resolves AFTER stop() — no strand", async () => {
    // The request is in flight when stop()/logout happens; it resolves afterwards. The late sentinel
    // must be released, not stored — a stored one would keep the screen awake with no way to give it
    // back.
    let resolveRequest!: (s: unknown) => void;
    const sentinel = { released: false, release: vi.fn(async () => {}) };
    const request = vi.fn(() => new Promise((r) => (resolveRequest = r as (s: unknown) => void)));
    const sa = new SessionActivity({
      wakeLock: { request } as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    const started = sa.start();
    await sa.stop();
    resolveRequest(sentinel);
    await started;
    await Promise.resolve();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it("serializes overlapping acquisitions to a single retained sentinel", async () => {
    // Two requests in flight at once (e.g. reacquire racing an earlier acquire): the superseded one is
    // released, the current one retained, so stop() later has exactly one live sentinel to give back —
    // never a stranded one.
    const resolvers: Array<(s: unknown) => void> = [];
    const sentinels = [
      { released: false, release: vi.fn(async () => {}) },
      { released: false, release: vi.fn(async () => {}) },
    ];
    const request = vi.fn(() => new Promise((r) => resolvers.push(r as (s: unknown) => void)));
    const sa = new SessionActivity({
      wakeLock: { request } as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    const started = sa.start(); // request #1 in flight
    sa.reacquire(); // request #2 in flight
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    // Resolve the SUPERSEDED request #1 first.
    resolvers[0]!(sentinels[0]);
    await started;
    await Promise.resolve();
    resolvers[1]!(sentinels[1]);
    await Promise.resolve();
    await Promise.resolve();
    expect(sentinels[0].release).toHaveBeenCalledTimes(1);
    expect(sentinels[1].release).not.toHaveBeenCalled();
    await sa.stop();
    expect(sentinels[1].release).toHaveBeenCalledTimes(1);
  });

  it("does not re-request a wake lock it still holds", async () => {
    const wl = fakeWakeLock();
    const sa = new SessionActivity({
      wakeLock: wl as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await sa.start();
    sa.reacquire(); // the tab became visible again, but the browser never dropped the lock
    await Promise.resolve();
    expect(wl.request).toHaveBeenCalledTimes(1);
  });

  it("neither requests a wake lock nor arms the idle timer before start()", async () => {
    const wl = fakeWakeLock();
    const setTimer = vi.fn(() => 1);
    const sa = new SessionActivity({ wakeLock: wl as never, now: () => 0, setTimer });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle: () => {} });
    sa.noteInteraction();
    sa.reacquire();
    await Promise.resolve();
    expect(wl.request).not.toHaveBeenCalled();
    expect(setTimer).not.toHaveBeenCalled();
  });

  it("keeps the newer sentinel when an older request rejects after it resolved", async () => {
    const settlers: Array<{ resolve: (s: unknown) => void; reject: (e: unknown) => void }> = [];
    const request = vi.fn(
      () =>
        new Promise((resolve, reject) =>
          settlers.push({ resolve: resolve as (s: unknown) => void, reject }),
        ),
    );
    const sentinel = { released: false, release: vi.fn(async () => {}) };
    const sa = new SessionActivity({
      wakeLock: { request } as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    const started = sa.start(); // request #1 in flight
    sa.reacquire(); // request #2 in flight
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    settlers[1]!.resolve(sentinel); // the current request wins and is stored
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    settlers[0]!.reject(new Error("NotAllowedError")); // the superseded request fails late
    await started;
    // Had the late rejection cleared the reference, this sentinel would be stranded and a reacquire
    // would request a third lock.
    sa.reacquire();
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    await sa.stop();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it("does not release again a late sentinel the browser already released", async () => {
    let resolveRequest!: (s: unknown) => void;
    const sentinel = { released: true, release: vi.fn(async () => {}) };
    const request = vi.fn(() => new Promise((r) => (resolveRequest = r as (s: unknown) => void)));
    const sa = new SessionActivity({
      wakeLock: { request } as never,
      now: () => 0,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    const started = sa.start();
    await sa.stop();
    resolveRequest(sentinel);
    await started;
    expect(sentinel.release).not.toHaveBeenCalled();
  });
});

describe("SessionActivity with its default platform dependencies", () => {
  afterEach(() => vi.useRealTimers());

  it("counts the idle timeout on the platform clock and timers", () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const sa = new SessionActivity({
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) },
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 60, onIdle });
    void sa.start();
    vi.advanceTimersByTime(59_000);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("cancels the pending platform timer on stop()", () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const sa = new SessionActivity({
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) },
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 60, onIdle });
    void sa.start();
    void sa.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120_000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("never signs out after stop(), even when configured or touched afterwards", () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const sa = new SessionActivity({
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) },
    });
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 60, onIdle });
    void sa.start();
    vi.advanceTimersByTime(30_000);
    void sa.stop();
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 30, onIdle });
    sa.noteInteraction();
    sa.reacquire();
    vi.advanceTimersByTime(600_000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("constructs and runs without a wake lock where the page has no navigator", async () => {
    const prev = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: undefined });
    let sa: SessionActivity;
    try {
      sa = new SessionActivity({ now: () => 0, setTimer: () => 0, clearTimer: () => {} });
    } finally {
      if (prev) Object.defineProperty(globalThis, "navigator", prev);
      else delete (globalThis as { navigator?: unknown }).navigator;
    }
    expect(globalThis.navigator).toBeDefined();
    sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
    await expect(sa.start()).resolves.toBeUndefined();
    await expect(sa.stop()).resolves.toBeUndefined();
  });
});

describe("bounded reader-payment idle protection", () => {
  afterEach(() => vi.useRealTimers());

  function running(timeoutSeconds: number | null = 300) {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const activity = new SessionActivity({
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) },
    });
    const config = { loggedIn: true, kind: "pos" as const, timeoutSeconds, onIdle };
    activity.configure(config);
    void activity.start();
    return { activity, onIdle, config };
  }

  it("waits for the own reader request and starts a full idle period when it ends", () => {
    const { activity, config, onIdle } = running();
    vi.advanceTimersByTime(299_000);
    activity.configure({ ...config, readerPaymentPending: true });
    vi.advanceTimersByTime(301_000);
    expect(onIdle).not.toHaveBeenCalled();
    activity.configure({ ...config, readerPaymentPending: false });
    vi.advanceTimersByTime(299_999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledOnce();
    void activity.stop();
  });

  it("does not renew the ten-minute protection on repeated configuration", () => {
    const { activity, config, onIdle } = running();
    activity.configure({ ...config, readerPaymentPending: true });
    vi.advanceTimersByTime(599_999);
    activity.configure({ ...config, readerPaymentPending: true });
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledOnce();
    void activity.stop();
  });

  it("keeps normal idle protection from a real interaction after the payment-only grace expires", () => {
    const { activity, config, onIdle } = running();
    activity.configure({ ...config, readerPaymentPending: true });
    vi.advanceTimersByTime(240_000);
    activity.noteInteraction();
    vi.advanceTimersByTime(240_000);
    activity.noteInteraction();
    vi.advanceTimersByTime(60_000);
    activity.noteInteraction();
    vi.advanceTimersByTime(90_000);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(209_999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledOnce();
    void activity.stop();
  });

  it("starts the normal idle period when idle sign-out is enabled during an old payment", () => {
    const { activity, config, onIdle } = running(null);
    activity.configure({ ...config, readerPaymentPending: true });
    vi.advanceTimersByTime(1_200_000);
    activity.configure({ ...config, timeoutSeconds: 300, readerPaymentPending: true });
    vi.advanceTimersByTime(299_999);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledOnce();
    void activity.stop();
  });

  it("does not shorten a longer profile idle time", () => {
    const { activity, config, onIdle } = running(900);
    activity.configure({ ...config, readerPaymentPending: true });
    vi.advanceTimersByTime(600_000);
    expect(onIdle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300_000);
    expect(onIdle).toHaveBeenCalledOnce();
    void activity.stop();
  });

  it("keeps disabled idle sign-out disabled even during a stuck reader request", () => {
    const { activity, config, onIdle } = running(null);
    activity.configure({ ...config, readerPaymentPending: true });
    vi.advanceTimersByTime(3_600_000);
    expect(onIdle).not.toHaveBeenCalled();
    void activity.stop();
  });

  describe("idleDeadline", () => {
    function activity(now: () => number) {
      return new SessionActivity({
        wakeLock: { request: async () => ({ released: false, release: async () => {} }) } as never,
        now,
        setTimer: () => 1,
        clearTimer: () => {},
      });
    }

    it("is null before the timer starts, while signed out and with no idle timeout", () => {
      const sa = activity(() => 1_000);
      sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle: () => {} });
      expect(sa.idleDeadline()).toBeNull();
      void sa.start();
      sa.configure({ loggedIn: false, kind: "pos", timeoutSeconds: 300, onIdle: () => {} });
      expect(sa.idleDeadline()).toBeNull();
      sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: null, onIdle: () => {} });
      expect(sa.idleDeadline()).toBeNull();
      sa.configure({ loggedIn: true, kind: "kds_station", timeoutSeconds: 300, onIdle: () => {} });
      expect(sa.idleDeadline()).toBeNull();
    });

    it("is null once stopped", () => {
      const sa = activity(() => 1_000);
      sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle: () => {} });
      void sa.start();
      void sa.stop();
      expect(sa.idleDeadline()).toBeNull();
    });

    it("is the idle deadline, moved on by each interaction", () => {
      let now = 1_000;
      const sa = activity(() => now);
      sa.configure({ loggedIn: true, kind: "pos", timeoutSeconds: 300, onIdle: () => {} });
      void sa.start();
      expect(sa.idleDeadline()).toBe(301_000);
      now = 5_000;
      sa.noteInteraction();
      expect(sa.idleDeadline()).toBe(305_000);
    });

    it("is the card reader's allowance when that ends later than the idle deadline", () => {
      let now = 1_000;
      const sa = activity(() => now);
      sa.configure({
        loggedIn: true,
        kind: "pos",
        timeoutSeconds: 60,
        onIdle: () => {},
        readerPaymentPending: true,
      });
      void sa.start();
      expect(sa.idleDeadline()).toBe(601_000);
      now = 700_000;
      sa.noteInteraction();
      expect(sa.idleDeadline()).toBe(760_000);
    });
  });
});
