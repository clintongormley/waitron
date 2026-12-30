import type { Database } from "@waitron/db";
import { steadyNow } from "@waitron/shared";

export interface ValidAnswer {
  /** Of the file that was checked, or the vault's revision when it was the installed certificate. */
  certificate: { fingerprint?: string; revision?: string | null };
  taxId: string;
  /** The name asked about, outside production: the answer then holds for it alone. */
  boundName?: string;
  checkedAt: Date;
  checkedEndpoint: string;
  /** The certificate's own dates. */
  validFrom: Date;
  validUntil: Date;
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

/** Forgets that answer alone, never one of a newer check. */
export function forgetValidAnswer(db: Database, personId: string, answer: ValidAnswer): void {
  const kept = people.get(db)?.get(personId);
  if (kept?.answer === answer) kept.answer = null;
}
