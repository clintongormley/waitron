import type { AttendanceFact } from "./attendance-types.js";

/** How a question's evidence names a fact. */
export const factEvidence = (fact: Pick<AttendanceFact, "source" | "key">): string =>
  `${fact.source}:${fact.key}`;

export const compareFacts = (a: AttendanceFact, b: AttendanceFact): number =>
  Date.parse(a.at) - Date.parse(b.at) ||
  a.source.localeCompare(b.source) ||
  a.key.localeCompare(b.key);

export type StaffActivitySide = "first" | "latest";
export const staffActivityFactKey = (rowId: string, side: StaffActivitySide, at: string): string =>
  `staff:${rowId}:${side}:${at}`;

const STAFF_EVIDENCE = /^order:staff:([^:]+):(first|latest):(.+)$/;
export function parseStaffEvidence(
  key: string,
): { row: string; side: StaffActivitySide; at: string } | undefined {
  const match = STAFF_EVIDENCE.exec(key);
  return match ? { row: match[1]!, side: match[2] as StaffActivitySide, at: match[3]! } : undefined;
}
export const isStaffEvidence = (key: string): boolean => key.startsWith("order:staff:");

/** One end of a staff-activity record, whatever time that end holds now. */
export function staffEndpoint(key: string): string {
  const parsed = parseStaffEvidence(key);
  return parsed ? `order:staff:${parsed.row}:${parsed.side}` : key;
}

/**
 * One till use: its record and time. A record keeps only its first and latest use, so the same use
 * can move from one end to the other when an earlier or later use arrives.
 */
export function tillUseOf(key: string): string {
  const parsed = parseStaffEvidence(key);
  return parsed ? `order:staff:${parsed.row}@${parsed.at}` : key;
}

/** The till use a question's card names: the earliest one among its evidence. */
export function namedTillUse(
  evidenceKeys: readonly string[],
): { key: string; at: string } | undefined {
  let named: { key: string; at: string; time: number } | undefined;
  for (const key of evidenceKeys) {
    const at = parseStaffEvidence(key)?.at;
    const time = at === undefined ? NaN : Date.parse(at);
    if (!Number.isFinite(time)) continue;
    if (!named || time < named.time || (time === named.time && key < named.key))
      named = { key, at: at!, time };
  }
  return named && { key: named.key, at: named.at };
}

export const rotaQuestionKey = (shiftId: string): string => `rota:${shiftId}`;
export const rotaShiftIdOf = (shiftKey: string): string | null =>
  shiftKey.startsWith("rota:") ? shiftKey.slice("rota:".length) : null;
export const isTillUseQuestionKey = (shiftKey: string): boolean => shiftKey.startsWith("activity:");

/** What an "I wasn't working" answer to a question would close; `undefined` when it allows none. */
export type NotWorkingTarget =
  { kind: "till-use"; at: string } | { kind: "rota-shift"; shiftId: string };
export type NotWorkingQuestion = {
  kind: "automatic-out" | "missing-times";
  openEntryId: string | null;
  shiftKey: string;
  evidenceKeys: readonly string[];
};
export function notWorkingTarget(question: NotWorkingQuestion): NotWorkingTarget | undefined {
  if (question.kind !== "missing-times" || question.openEntryId !== null) return undefined;
  if (isTillUseQuestionKey(question.shiftKey)) {
    const at = namedTillUse(question.evidenceKeys)?.at;
    return at === undefined ? undefined : { kind: "till-use", at };
  }
  const shiftId = rotaShiftIdOf(question.shiftKey);
  return shiftId === null ? undefined : { kind: "rota-shift", shiftId };
}
export const isTillUseQuestion = (question: NotWorkingQuestion): boolean =>
  notWorkingTarget(question)?.kind === "till-use";

const FOLLOW_UP = ":from:";
/** A gap whose question was answered not working asks about what is left under this key. */
export const followUpKey = (key: string, earliest: AttendanceFact): string =>
  `${key}${FOLLOW_UP}${factEvidence(earliest)}`;
/** The gap a follow-up question belongs to, or `null` for a gap's own question. */
export const followUpGap = (shiftKey: string): string | null => {
  const at = shiftKey.indexOf(FOLLOW_UP);
  return at === -1 ? null : shiftKey.slice(0, at);
};
