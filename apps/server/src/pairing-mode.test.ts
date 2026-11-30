import { describe, expect, it, vi } from "vitest";
import { PAIRING_HOLD_MS, createPairingMode } from "./pairing-mode.js";
import { JOIN_TTL_MS } from "./join-requests.js";
import { LiveEvents } from "./live-api.js";

function atClock() {
  let t = 1_000;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}
const ids = () => {
  let n = 0;
  return () => `hold-${++n}`;
};

describe("createPairingMode", () => {
  it("stamps the next device ask one millisecond after the last written at the same wall time", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now });
    const first = mode.nextDeviceAskAt();
    expect(first).toBe("1970-01-01T00:00:01.000Z");
    mode.rememberDeviceAskAt(first);
    const second = mode.nextDeviceAskAt();
    expect(second).toBe("1970-01-01T00:00:01.001Z");
    mode.rememberDeviceAskAt(second);
    // A distinct new device can still use wall time in this millisecond.
    mode.rememberDeviceAskAt(first);
    expect(mode.nextDeviceAskAt()).toBe("1970-01-01T00:00:01.002Z");
  });

  it("uses wall time after a backward clock step inside the lapse limit", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now });
    mode.rememberDeviceAskAt(mode.nextDeviceAskAt());
    clock.advance(-500);
    const afterStep = mode.nextDeviceAskAt();
    expect(afterStep).toBe("1970-01-01T00:00:00.500Z");
    mode.rememberDeviceAskAt(afterStep);
    expect(mode.nextDeviceAskAt()).toBe("1970-01-01T00:00:00.501Z");
  });

  it("allows a stamp at the lapse limit and falls back to wall time before exceeding it", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now });
    mode.rememberDeviceAskAt(new Date(clock.now() + JOIN_TTL_MS - 1).toISOString());
    const atLimit = mode.nextDeviceAskAt();
    expect(Date.parse(atLimit) - clock.now()).toBe(JOIN_TTL_MS);
    mode.rememberDeviceAskAt(atLimit);
    const fallback = mode.nextDeviceAskAt();
    expect(Date.parse(fallback)).toBe(clock.now());
    mode.rememberDeviceAskAt(fallback);
    expect(Date.parse(mode.nextDeviceAskAt())).toBe(clock.now() + 1);
  });

  it("publishes opening, renewal, claims and release to the live bus", () => {
    const bus = new LiveEvents();
    const seen: string[] = [];
    bus.subscribe((event) => {
      if (event.kind === "change") seen.push(...event.change.resources.map((r) => r.type));
    });
    const mode = createPairingMode({
      changed: () => bus.publish({ resources: [{ type: "pairing" }] }),
    });
    const { holdId } = mode.open();
    expect(seen).toEqual(["pairing"]);
    mode.renew(holdId);
    mode.claim("request-1", { holdId, sessionKey: "key", personName: "Alex" });
    expect(seen).toEqual(["pairing", "pairing", "pairing"]);
    mode.release(holdId);
    mode.dropClaim("request-1");
    expect(seen).toEqual(["pairing", "pairing", "pairing", "pairing", "pairing"]);
  });

  it("publishes a hold's lapse without waiting for a reader", async () => {
    vi.useFakeTimers();
    const bus = new LiveEvents();
    const seen: string[] = [];
    bus.subscribe((event) => {
      if (event.kind === "change") seen.push(...event.change.resources.map((r) => r.type));
    });
    const mode = createPairingMode({
      holdMs: 1000,
      changed: () => bus.publish({ resources: [{ type: "pairing" }] }),
    });
    try {
      mode.open();
      await vi.advanceTimersByTimeAsync(999);
      expect(seen).toEqual(["pairing"]);
      await vi.advanceTimersByTimeAsync(1);
      expect(seen).toEqual(["pairing", "pairing"]);
      expect(mode.isOpen()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is shut on a fresh holder — a restart never inherits an open door", () => {
    const mode = createPairingMode();
    expect(mode.isOpen()).toBe(false);
    expect(mode.openUntil()).toBeNull();
    expect(mode.openSince()).toBeNull();
  });

  it("a hold opens the window until it lapses", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    const { holdId, openUntil } = mode.open();
    expect(holdId).toBe("hold-1");
    expect(Date.parse(openUntil)).toBe(1_000 + PAIRING_HOLD_MS);
    clock.advance(PAIRING_HOLD_MS - 1);
    expect(mode.isOpen()).toBe(true);
    clock.advance(1);
    expect(mode.isOpen()).toBe(false);
    expect(mode.openUntil()).toBeNull();
    expect(mode.hasHold(holdId)).toBe(false);
  });

  it("renewing a live hold moves its lapse; an unknown or lapsed hold is refused", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    const { holdId } = mode.open();
    clock.advance(PAIRING_HOLD_MS - 10);
    expect(mode.renew(holdId)).toEqual({
      openUntil: new Date(clock.now() + PAIRING_HOLD_MS).toISOString(),
    });
    expect(mode.renew("nope")).toBeNull();
    clock.advance(PAIRING_HOLD_MS);
    expect(mode.renew(holdId)).toBeNull();
  });

  it("releasing one hold leaves the window open while another is live", () => {
    const mode = createPairingMode({ newId: ids() });
    const a = mode.open();
    mode.open();
    mode.release(a.holdId);
    expect(mode.isOpen()).toBe(true);
  });

  it("the window shuts when its last hold is released", () => {
    const mode = createPairingMode({ newId: ids() });
    const a = mode.open();
    mode.release(a.holdId);
    expect(mode.isOpen()).toBe(false);
    expect(mode.openUntil()).toBeNull();
    expect(mode.openSince()).toBeNull();
  });

  it("openSince stays at the start of an unbroken open period and restarts after a shut", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    const a = mode.open();
    clock.advance(1_000);
    mode.open();
    mode.release(a.holdId);
    expect(mode.openSince()).toBe(new Date(1_000).toISOString());
    clock.advance(2 * PAIRING_HOLD_MS);
    expect(mode.openSince()).toBeNull();
    mode.open();
    expect(mode.openSince()).toBe(new Date(clock.now()).toISOString());
  });

  it("opening is null while shut and stays the same through one unbroken opening", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    expect(mode.opening()).toBeNull();
    const a = mode.open();
    const first = mode.opening();
    expect(first).not.toBeNull();
    clock.advance(1_000);
    mode.open();
    mode.release(a.holdId);
    expect(mode.opening()).toBe(first);
    clock.advance(2 * PAIRING_HOLD_MS);
    expect(mode.opening()).toBeNull();
  });

  it("opening differs after a shut and reopen within the same millisecond", () => {
    const frozen = () => 5_000;
    const mode = createPairingMode({ now: frozen, steady: frozen, newId: ids() });
    const a = mode.open();
    const first = mode.opening();
    mode.release(a.holdId);
    expect(mode.opening()).toBeNull();
    mode.open();
    expect(mode.opening()).not.toBeNull();
    expect(mode.opening()).not.toBe(first);
  });

  it("opening stays the same when the wall clock steps back during one opening", () => {
    let wall = 10_000_000;
    const mode = createPairingMode({ now: () => wall, steady: () => 1_000, newId: ids() });
    mode.open();
    const first = mode.opening();
    wall = 1_000;
    expect(mode.openSince()).toBe(new Date(1_000).toISOString());
    expect(mode.opening()).toBe(first);
  });

  it("openUntil is the latest live hold's lapse", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    mode.open();
    clock.advance(5_000);
    const later = mode.open();
    expect(mode.openUntil()).toBe(later.openUntil);
  });

  it("a claim lives as long as its hold, then is orphaned until dropped", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    const { holdId } = mode.open();
    const claim = { holdId, sessionKey: "k", personName: "Anna" };
    mode.claim("r1", claim);
    expect(mode.claimOf("r1")).toEqual(claim);
    expect(mode.orphanedClaims()).toEqual([]);
    mode.release(holdId);
    expect(mode.claimOf("r1")).toBeUndefined();
    expect(mode.orphanedClaims()).toEqual(["r1"]);
    mode.dropClaim("r1");
    expect(mode.orphanedClaims()).toEqual([]);
  });

  it("a claim is orphaned once its hold lapses on the clock, with no other read first", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    const { holdId } = mode.open();
    mode.claim("r1", { holdId, sessionKey: "k", personName: "Anna" });
    clock.advance(PAIRING_HOLD_MS);
    expect(mode.orphanedClaims()).toEqual(["r1"]);
  });

  it("openUntil is null when it is the first read after the last hold lapses", () => {
    const clock = atClock();
    const mode = createPairingMode({ now: clock.now, steady: clock.now, newId: ids() });
    mode.open();
    clock.advance(PAIRING_HOLD_MS);
    expect(mode.openUntil()).toBeNull();
  });

  it("times holds on the steady clock, answers wall-clock times, and moves openSince back but never forward with the wall clock", () => {
    const day = 86_400_000;
    let steady = 1_000;
    let wall = 400 * day;
    vi.spyOn(performance, "now").mockImplementation(() => steady);
    vi.spyOn(Date, "now").mockImplementation(() => wall);
    try {
      const mode = createPairingMode({ newId: ids() });
      const { holdId, openUntil } = mode.open();
      expect(openUntil).toBe(new Date(400 * day + PAIRING_HOLD_MS).toISOString());
      mode.claim("r1", { holdId, sessionKey: "k", personName: "Anna" });
      for (const stepped of [0, 800 * day]) {
        wall = stepped;
        expect(mode.isOpen()).toBe(true);
        expect(mode.openSince()).toBe(new Date(0).toISOString());
        expect(mode.openUntil()).toBe(new Date(stepped + PAIRING_HOLD_MS).toISOString());
        expect(mode.orphanedClaims()).toEqual([]);
      }
      steady += 60_000;
      expect(mode.renew(holdId)).toEqual({
        openUntil: new Date(800 * day + PAIRING_HOLD_MS).toISOString(),
      });
      steady += PAIRING_HOLD_MS - 1;
      expect(mode.hasHold(holdId)).toBe(true);
      steady += 1;
      expect(mode.isOpen()).toBe(false);
      expect(mode.openSince()).toBeNull();
      expect(mode.orphanedClaims()).toEqual(["r1"]);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
