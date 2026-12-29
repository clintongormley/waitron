import type { ModuleClockSetRequest } from "./operation-preparation.js";
export const AGREEMENT_MS = 30_000;

export interface ClockMoment {
  readonly wall: number;
  readonly monotonic: number;
}

// Steady-clock fields must come from this process's steady clock (performance.now(), or the
// host's testClock.monotonic); readings on another clock are judged stale.
export type DeviceClockReading =
  | {
      readonly result: "usable";
      readonly instantMs: number;
      readonly uncertaintyMs: number;
      readonly wallStartedMs: number;
      readonly wallFinishedMs: number;
      readonly monotonicStartedMs: number;
      readonly monotonicFinishedMs: number;
    }
  | { readonly result: "unavailable"; readonly reason: "same_machine" | "challenge" };

export interface KeptClockConfirmation {
  readonly reading: DeviceClockReading;
  /** The box's boot reading when it was kept. */
  readonly boot: {
    readonly bootId: string | null;
    readonly uptimeMs: number;
    readonly wallMs: number;
  };
}

export function measureDeviceReading(
  issued: ClockMoment | undefined,
  instantMs: number,
  received: ClockMoment,
  onBox: boolean,
): DeviceClockReading {
  if (onBox) return { result: "unavailable", reason: "same_machine" };
  const elapsed = issued === undefined ? NaN : received.monotonic - issued.monotonic;
  if (
    issued === undefined ||
    !Number.isSafeInteger(instantMs) ||
    !Number.isFinite(elapsed) ||
    elapsed < 0 ||
    elapsed > 5000 ||
    Math.abs(received.wall - issued.wall - elapsed) > 1000
  )
    return { result: "unavailable", reason: "challenge" };
  return {
    result: "usable",
    instantMs,
    uncertaintyMs: elapsed / 2,
    wallStartedMs: issued.wall,
    wallFinishedMs: received.wall,
    monotonicStartedMs: issued.monotonic,
    monotonicFinishedMs: received.monotonic,
  };
}

/** How far the box's wall clock may drift against its steady clock before it counts as stepped. */
export const STEP_MS = 1000;
/** The box's time `kept` carries forward to `boot`'s uptime: none after a restart, or once the
 * wall clock has moved against the uptime as a step does. */
export function keptInstantMs(
  kept: { bootId: string | null; uptimeMs: number; wallMs: number } | undefined,
  boot: { bootId: string; uptimeMs: number },
  wallMs: number,
): number | undefined {
  if (
    kept === undefined ||
    kept.bootId !== boot.bootId ||
    !(Number.isFinite(kept.uptimeMs) && kept.uptimeMs >= 0)
  )
    return undefined;
  const instantMs = kept.wallMs + boot.uptimeMs - kept.uptimeMs;
  return Math.abs(wallMs - instantMs) <= STEP_MS ? instantMs : undefined;
}

export function deviceClockSetRequest(
  reading: Extract<DeviceClockReading, { result: "usable" }>,
): ModuleClockSetRequest {
  // The device read its clock at the round trip's midpoint, give or take half of it.
  const halfMs = reading.uncertaintyMs;
  const wallMs = reading.wallFinishedMs - halfMs;
  return {
    offsetMs: Math.round(reading.instantMs - wallMs),
    agreesWithinMs: AGREEMENT_MS,
    measuredAt: { wallMs, monoMs: reading.monotonicFinishedMs - halfMs },
    reading: {
      boxAt: new Date(Math.round(wallMs)).toISOString(),
      witnessAt: new Date(reading.instantMs).toISOString(),
      uncertaintyMs: Math.ceil(halfMs),
    },
  };
}
