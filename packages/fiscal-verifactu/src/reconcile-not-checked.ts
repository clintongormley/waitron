import { and, eq, isNotNull } from "drizzle-orm";
import { currentIncidentsOf, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { incidents, type Transaction } from "@waitron/db";
import { AppError, jobOrigin, type ErrorParams } from "@waitron/shared";
import "./errors.js";
import type { NotCheckedEntry } from "./filing-overview-types.js";

export const NOT_CHECKED = "fiscal.reconcile_not_checked";
const ORIGIN = jobOrigin("fiscal_filing");
const NAMED = 20;

export function notCheckedEntries(params: unknown): NotCheckedEntry[] {
  const periods = (params as Partial<ErrorParams[typeof NOT_CHECKED]> | undefined)?.periods;
  return Array.isArray(periods) ? periods : [];
}

/**
 * Keeps one open alert covering every month whose last completed check left something not checked.
 * An open alert's params never change, so a changed set replaces it. What a person marked handled
 * comes back only when that month's entry changes.
 */
export async function refreshNotCheckedAlert(
  tx: Transaction,
  month: string,
  { notChecked = [], unplaced = 0 }: { notChecked?: readonly string[]; unplaced?: number },
  now: Date,
): Promise<void> {
  const { open } = await currentIncidentsOf(tx, { origin: ORIGIN, code: NOT_CHECKED });
  const before = open === null ? [] : notCheckedEntries(open.params);
  const invoices = [...new Set(notChecked)].sort();
  const more = invoices.length - NAMED;
  const found: NotCheckedEntry[] = [];
  if (invoices.length > 0)
    found.push({
      month,
      numbers: invoices.slice(0, NAMED).join(", ") + (more > 0 ? ` +${more}` : ""),
    });
  if (unplaced > 0) found.push({ month, unplaced: true, count: unplaced });
  if (open === null && found.length === 0) return;

  const handled = await tx
    .select({ params: incidents.params })
    .from(incidents)
    .where(and(eq(incidents.code, NOT_CHECKED), isNotNull(incidents.acknowledgedBy)));
  const seen = new Set(
    handled
      .flatMap(({ params }) => notCheckedEntries(params))
      .map((entry) => JSON.stringify(entry)),
  );
  const periods = [
    ...before.filter((entry) => entry.month !== month),
    ...found.filter((entry) => !seen.has(JSON.stringify(entry))),
  ].sort((a, b) => a.month.localeCompare(b.month));
  if (JSON.stringify(periods) === JSON.stringify(before)) return;
  if (open !== null) await markIncidentHandled(tx, { id: open.id, personId: null, handledAt: now });
  if (periods.length === 0) return;
  await recordIncidentOnce(tx, {
    origin: ORIGIN,
    error: new AppError(NOT_CHECKED, { periods }),
    severity: "warning",
    detectedAt: now,
  });
}
