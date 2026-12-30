import { isReleaseVersion } from "@waitron/shared";
import { isRecord } from "./boot-peer-check.js";

const SPARE_STEPS = ["waiting", "installing", "finished", "went-back"] as const;

/** Whose turn it is to upgrade on a pair of boxes: what the main box tells its spare. */
export interface PairTurn {
  kind: "waitron";
  version: string;
  /** Whether the main box's own trial of that version passed. */
  trialPassed: boolean;
  spareStep: (typeof SPARE_STEPS)[number];
}

/** A turn another box sent, or `null` for one this box cannot read. */
export function readableTurn(value: unknown): PairTurn | null {
  if (!isRecord(value)) return null;
  const { kind, version, trialPassed } = value;
  const spareStep = SPARE_STEPS.find((step) => step === value.spareStep);
  if (
    kind !== "waitron" ||
    typeof version !== "string" ||
    !isReleaseVersion(version) ||
    typeof trialPassed !== "boolean" ||
    spareStep === undefined
  )
    return null;
  return { kind, version, trialPassed, spareStep };
}

/** The last turn set, held only in memory and for at most `maxAgeMs`. */
export function createTurnMemory(maxAgeMs = Infinity) {
  let held: { at: number; turn: PairTurn } | null = null;
  return {
    set(turn: PairTurn | null) {
      held = turn && { at: performance.now(), turn };
    },
    current: () => (held !== null && performance.now() - held.at <= maxAgeMs ? held.turn : null),
  };
}
