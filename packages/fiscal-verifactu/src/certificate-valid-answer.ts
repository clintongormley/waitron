import type { Database } from "@waitron/db";
import { steadyNow } from "@waitron/shared";

export interface ValidAnswer {
  /** Of the file that was checked, or the vault's revision when it was the installed certificate. */
  certificate: { fingerprint?: string; revision?: string | null };
  taxId: string;
  /** Only when AEAT's answer holds for this name alone. */
  boundName?: string;
  checkedAt: Date;
  checkedEndpoint: string;
}

interface Kept {
  answer: ValidAnswer | null;
  at: number;
}

const LASTS_MS = 15 * 60_000;
const people = new WeakMap<Database, Map<string, Kept>>();

/** Forgets the person's answer. Only the check that began last fills what is read, so an older one
 * that ends later is not remembered. */
export function beginCheck(db: Database, personId: string): Kept {
  const kept: Kept = { answer: null, at: 0 };
  people.set(db, (people.get(db) ?? new Map<string, Kept>()).set(personId, kept));
  return kept;
}

/** Keeps that AEAT accepted a certificate, in memory alone: never the file or its passphrase. */
export function rememberValidAnswer(kept: Kept, answer: ValidAnswer, at = steadyNow()): void {
  kept.answer = answer;
  kept.at = at;
}

export function readValidAnswer(db: Database, personId: string): ValidAnswer | null {
  const kept = people.get(db)?.get(personId);
  return kept === undefined || steadyNow() - kept.at >= LASTS_MS ? null : kept.answer;
}

export function forgetValidAnswer(db: Database, personId: string): void {
  people.get(db)?.delete(personId);
}
