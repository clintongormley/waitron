import { vi } from "vitest";
import { boxHostnameFor, sameBoxName } from "../box-name.js";
import * as reservedIdentity from "../reserved-identity.js";

/**
 * `nodeId`, or `nodeId` with its first four hex digits replaced, so that its box name is none of
 * `usedIds`': a box name is only the id's first four hex digits, so two random ids can clash.
 */
export function distinctBoxNodeId(usedIds: readonly string[], nodeId: string): string {
  let distinct = nodeId;
  for (let prefix = 0; usedIds.some((used) => sameBoxName(used, distinct)); prefix += 1) {
    distinct = prefix.toString(16).padStart(4, "0") + nodeId.slice(4);
  }
  return distinct;
}

/** The draw {@link drawDistinctBoxName} or {@link drawDistinctBoxNames} has set and not yet released. */
let pending: object | undefined;

function claim(): object {
  if (pending !== undefined)
    throw new Error(
      "Another distinct-name draw is still in force (one not yet taken, or `drawDistinctBoxNames` not yet restored): two in one process would take each other's identity",
    );
  pending = {};
  return pending;
}

/**
 * Makes the next standby identity this process draws take a box name none of `usedIds` gives.
 * Answers a description of the names, for a failure message, and the restore, to call once the
 * join has drawn (or failed before drawing). Refuses while another draw is still waiting.
 */
export function drawDistinctBoxName(usedIds: readonly string[]): {
  names: string;
  restore: () => void;
} {
  const own = claim();
  const identity = reservedIdentity.generateStandbyIdentity();
  const nodeId = distinctBoxNodeId(usedIds, identity.nodeId);
  const draw = vi.spyOn(reservedIdentity, "generateStandbyIdentity");
  const restore = () => {
    if (pending !== own) return;
    pending = undefined;
    draw.mockRestore();
  };
  draw.mockImplementationOnce(() => {
    restore();
    return { ...identity, nodeId };
  });
  return { names: describeNames(nodeId, usedIds), restore };
}

/**
 * Until the restore it answers, every standby identity this process draws takes a box name none of
 * `usedIds()` gives, for a suite whose joins draw more than once. Refuses while another draw is in
 * force, and every other draw refuses until this one is restored.
 */
export function drawDistinctBoxNames(usedIds: () => readonly string[]): () => void {
  const own = claim();
  const generate = reservedIdentity.generateStandbyIdentity;
  const draw = vi.spyOn(reservedIdentity, "generateStandbyIdentity").mockImplementation(() => {
    const identity = generate();
    return { ...identity, nodeId: distinctBoxNodeId(usedIds(), identity.nodeId) };
  });
  return () => {
    if (pending !== own) return;
    pending = undefined;
    draw.mockRestore();
  };
}

function describeNames(nodeId: string, usedIds: readonly string[]): string {
  const used = [...new Set(usedIds.map(boxHostnameFor))].join(", ");
  return `the joining box drew ${boxHostnameFor(nodeId)}; names in use on the main box are ${used}`;
}

/** A failure naming the boxes when `code` is the refusal a name clash gives, or undefined. */
export function nameClashFailure(code: unknown, names: string, cause?: unknown): Error | undefined {
  return code === "mirror.standby_name_taken"
    ? new Error(`The join was refused mirror.standby_name_taken: ${names}`, { cause })
    : undefined;
}

/** The `error.code` of a refusal's body, if it has one. */
export function refusalCode(body: unknown): unknown {
  return (body as { error?: { code?: unknown } } | null)?.error?.code;
}
