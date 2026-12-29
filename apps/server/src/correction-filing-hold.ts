import type { Database } from "@waitron/db";
import { perDatabase } from "./live-in-process.js";

const holdsOf = perDatabase(() => new Map<string, number>());

/**
 * Keeps `sweepInvoiceCorrections` from filing the correction `correctionId` while a person at a
 * till or on the Dashboard waits on a request that may file it, so that request files it before it
 * answers; returns what lets it go, once. Taken before that request can save the correction's last
 * leg as completed, so a sweep that reads the correction as settled finds it held until the
 * request's own filing attempt has ended. Counted, so two requests on one correction each keep it
 * held.
 */
export function holdCorrectionFiling(db: Database, correctionId: string): () => void {
  const holds = holdsOf(db);
  holds.set(correctionId, (holds.get(correctionId) ?? 0) + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = holds.get(correctionId)! - 1;
    if (left === 0) holds.delete(correctionId);
    else holds.set(correctionId, left);
  };
}

export function correctionFilingHeld(db: Database, correctionId: string): boolean {
  return holdsOf(db).has(correctionId);
}
