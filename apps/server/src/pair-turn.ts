import { isReleaseVersion } from "@waitron/shared";
import { isRecord } from "./boot-peer-check.js";

/**
 * The version a main box tells its spare to install. Only its installer sets it, after this box's
 * own trial of it passed, or by hand, as what the spare already runs, to tell it of this upgrade.
 */
export interface PairTurn {
  kind: "waitron";
  version: string;
}

/** A turn another box sent, or `null` for one this box cannot read. */
export function readableTurn(value: unknown): PairTurn | null {
  if (!isRecord(value)) return null;
  const { kind, version } = value;
  if (kind !== "waitron" || typeof version !== "string" || !isReleaseVersion(version)) return null;
  return { kind, version };
}

/** The last turn set, held only in memory and for at most `maxAgeMs`. */
export function createTurnMemory(maxAgeMs: number) {
  let held: { at: number; turn: PairTurn } | null = null;
  return {
    set(turn: PairTurn | null) {
      held = turn && { at: performance.now(), turn };
    },
    current: () => (held !== null && performance.now() - held.at <= maxAgeMs ? held.turn : null),
  };
}
