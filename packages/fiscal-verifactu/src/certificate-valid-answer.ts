import type { Database } from "@waitron/db";
import { steadyNow } from "@waitron/shared";

export interface ValidAnswer {
  /** The file that was checked, or the vault's revision when it was the installed certificate. */
  certificate: { fingerprint: string } | { revision: string };
  taxId: string;
  /** Only when AEAT's answer holds for this name alone. */
  boundName?: string;
  checkedAt: Date;
  /** The AEAT address that answered. */
  endpoint: string;
}

const LASTS_MS = 15 * 60_000;
const answers = new WeakMap<Database, Map<string, { answer: ValidAnswer; at: number }>>();

/** Keeps that AEAT accepted a certificate, in memory alone: never the file or its passphrase. */
export function rememberValidAnswer(
  db: Database,
  personId: string,
  answer: ValidAnswer,
  now: () => number = steadyNow,
): void {
  const people = answers.get(db) ?? new Map();
  answers.set(db, people.set(personId, { answer, at: now() }));
}

export function readValidAnswer(
  db: Database,
  personId: string,
  now: () => number = steadyNow,
): ValidAnswer | null {
  const kept = answers.get(db)?.get(personId);
  return kept === undefined || now() - kept.at >= LASTS_MS ? null : kept.answer;
}

export function forgetValidAnswer(db: Database, personId: string): void {
  answers.get(db)?.delete(personId);
}
