import { AGREEMENT_MS, keptInstantMs, measureDeviceReading } from "@waitron/module";
import type { BootReading } from "./boot-reader.js";
import { clockChallenges } from "./clock-challenges.js";

export function goLiveClock(steady: () => number, wall: () => number, readBoot: () => BootReading) {
  const challenges = clockChallenges({ steady, wall });
  let held: { session: string; expires: number; instant: () => number | undefined } | undefined;
  function peek(session: string) {
    if (held && steady() >= held.expires) held = undefined;
    return held?.session === session ? held.instant : undefined;
  }
  return {
    issue: challenges.issue,
    confirm(session: string, sent: Record<string, unknown>, onBox: boolean) {
      const challenge =
        typeof sent.challengeId === "string" ? challenges.take(session, sent.challengeId) : null;
      if (!challenge || sent.confirmed !== true) return { result: "challenge" };
      if (held?.session === session) held = undefined;
      const { wallMs, monoMs } = challenge.issuedAt;
      const reading = measureDeviceReading(
        { wall: wallMs, monotonic: monoMs },
        typeof sent.instantMs === "number" ? sent.instantMs : NaN,
        { wall: wall(), monotonic: steady() },
        onBox,
      );
      if (reading.result === "unavailable") return { result: reading.reason };
      const { instantMs: deviceMs, wallFinishedMs: serverMs } = reading;
      if (Math.abs(deviceMs - (serverMs - reading.uncertaintyMs)) > AGREEMENT_MS)
        return { result: "differs", deviceMs, serverMs };
      const boot = readBoot();
      if (boot.id === null || !Number.isFinite(boot.ms)) return { result: "boot_unavailable" };
      const kept = { bootId: boot.id, uptimeMs: boot.ms, wallMs: serverMs };
      held = {
        session,
        expires: steady() + 15 * 60_000,
        instant: () => {
          const { id, ms } = readBoot();
          return id === null
            ? undefined
            : keptInstantMs(kept, { bootId: id, uptimeMs: ms }, wall());
        },
      };
      return { result: "confirmed", deviceMs, serverMs };
    },
    peek,
    take(session: string) {
      const instant = peek(session);
      if (instant) held = undefined;
      return instant;
    },
  };
}
