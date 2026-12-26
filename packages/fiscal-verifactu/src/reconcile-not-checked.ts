import { and, eq, isNotNull } from "drizzle-orm";
import { currentIncidentsOf, markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { incidents, type Transaction } from "@waitron/db";
import { AppError, jobOrigin, type ErrorParams } from "@waitron/shared";
import "./errors.js";

/** What one month's check left not checked; `month` is `YYYY-MM`. */
export type NotCheckedEntry =
  /** `numbers` is what the alert shows: the first of `invoices`, with how many more. */
  | { month: string; numbers: string; invoices: string[] }
  /** How many records name no invoice. */
  | { month: string; unplaced: true; count: number };

const NOT_CHECKED = "fiscal.reconcile_not_checked";
const ORIGIN = jobOrigin("fiscal_filing");
const NAMED = 5;
const DAY_MS = 86_400_000;

function notCheckedEntries(params: unknown): NotCheckedEntry[] {
  const periods = (params as Partial<ErrorParams[typeof NOT_CHECKED]> | undefined)?.periods;
  return Array.isArray(periods) ? periods : [];
}

/**
 * Keeps one open alert covering every month whose last completed check left something not checked.
 * An incident is never rewritten, so a changed list replaces the open one, keeping its time. What a
 * person marked handled never comes back, and what is found after that waits a day.
 */
export async function refreshNotCheckedAlert(
  tx: Transaction,
  month: string,
  { notChecked = [], unplaced = 0 }: { notChecked?: readonly string[]; unplaced?: number },
  now: Date,
): Promise<void> {
  const { open } = await currentIncidentsOf(tx, { origin: ORIGIN, code: NOT_CHECKED });
  if (open === null && notChecked.length === 0 && unplaced === 0) return;
  const handled = await tx
    .select({ params: incidents.params, at: incidents.acknowledgedAt })
    .from(incidents)
    .where(and(eq(incidents.code, NOT_CHECKED), isNotNull(incidents.acknowledgedBy)));
  const known = new Set<string>();
  // Records that name no invoice cannot be told apart, so only a number above those handled is new.
  let count = unplaced;
  for (const entry of handled.flatMap(({ params }) => notCheckedEntries(params))) {
    if (entry.month !== month) continue;
    if ("count" in entry) count -= entry.count;
    else for (const invoice of entry.invoices) known.add(invoice);
  }
  const invoices = [...new Set(notChecked)]
    .filter((invoice) => !known.has(invoice))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const more = invoices.length - NAMED;
  const numbers = invoices.slice(0, NAMED).join(", ") + (more > 0 ? ` +${more}` : "");

  const before = open === null ? [] : notCheckedEntries(open.params);
  const periods = before.filter((entry) => entry.month !== month);
  if (invoices.length > 0) periods.push({ month, numbers, invoices });
  if (count > 0) periods.push({ month, unplaced: true, count });
  periods.sort((a, b) => a.month.localeCompare(b.month));
  if (JSON.stringify(periods) === JSON.stringify(before)) return;
  if (open === null) {
    const waiting = handled.some(({ at }) => Math.abs(now.getTime() - Date.parse(at!)) < DAY_MS);
    if (waiting) return;
  } else await markIncidentHandled(tx, { id: open.id, personId: null, handledAt: now });
  if (periods.length === 0) return;
  await recordIncidentOnce(tx, {
    origin: ORIGIN,
    error: new AppError(NOT_CHECKED, { periods }),
    severity: "warning",
    detectedAt: open?.detectedAt ?? now,
  });
}
