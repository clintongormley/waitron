import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { markIncidentHandled, recordIncidentOnce } from "@waitron/core";
import { incidents, type Transaction } from "@waitron/db";
import { AppError, jobOrigin, type ErrorParams } from "@waitron/shared";
import type { NotCheckedEntry } from "./errors.js";

const NOT_CHECKED = "fiscal.reconcile_not_checked";
const ORIGIN = jobOrigin("fiscal_filing");
const NAMED = 5;
const DAY_MS = 86_400_000;
const NUMBER_ORDER = new Intl.Collator("en", { numeric: true });

function notCheckedEntries(params: unknown): NotCheckedEntry[] {
  const periods = (params as Partial<ErrorParams[typeof NOT_CHECKED]> | undefined)?.periods;
  return Array.isArray(periods) ? periods : [];
}

/** The months the open alert names, so that a check can clear them. */
export async function openNotCheckedMonths(tx: Transaction): Promise<string[]> {
  const [open] = await tx
    .select({ params: incidents.params })
    .from(incidents)
    .where(and(eq(incidents.code, NOT_CHECKED), isNull(incidents.acknowledgedAt)));
  return notCheckedEntries(open?.params).map((entry) => entry.month);
}

/**
 * Keeps one open alert covering every month whose last completed check left something not checked.
 * An incident is never rewritten, so a changed list replaces the open one, keeping its time. What a
 * person marked handled never comes back; from then on, a new alert waits a day after the last one
 * was handled or raised.
 */
export async function refreshNotCheckedAlert(
  tx: Transaction,
  month: string,
  {
    notChecked = [],
    unplaced = 0,
    unreadPages = 0,
  }: { notChecked?: readonly string[]; unplaced?: number; unreadPages?: number },
  now: Date,
): Promise<void> {
  const rows = await tx
    .select()
    .from(incidents)
    .where(
      and(
        eq(incidents.code, NOT_CHECKED),
        or(isNull(incidents.acknowledgedAt), isNotNull(incidents.acknowledgedBy)),
      ),
    );
  const open = rows.find((row) => row.acknowledgedAt === null);
  const handled = rows.filter((row) => row !== open);
  const known = new Set<string>();
  // Records that name no invoice cannot be told apart, so only a number above those handled is new.
  // Pages apart, or one such record handled would hide a page nobody could read.
  let pages = unreadPages;
  let records = unplaced - unreadPages;
  for (const entry of handled.flatMap(({ params }) => notCheckedEntries(params))) {
    if (entry.month !== month) continue;
    if ("count" in entry) {
      pages -= entry.pages ?? 0;
      records -= entry.count - (entry.pages ?? 0);
    } else for (const invoice of entry.invoices) known.add(invoice);
  }
  pages = Math.max(pages, 0);
  const count = pages + Math.max(records, 0);
  const invoices = [...new Set(notChecked)]
    .filter((invoice) => !known.has(invoice))
    .sort((a, b) => NUMBER_ORDER.compare(a, b) || (a < b ? -1 : 1));
  const more = invoices.length - NAMED;
  const numbers = invoices.slice(0, NAMED).join(", ") + (more > 0 ? ` +${more}` : "");

  const before = notCheckedEntries(open?.params);
  const periods = before.filter((entry) => entry.month !== month);
  if (invoices.length > 0) periods.push({ month, numbers, invoices });
  if (count > 0) periods.push({ month, left: "unplaced", count, ...(pages > 0 && { pages }) });
  periods.sort((a, b) => a.month.localeCompare(b.month));
  if (JSON.stringify(periods) === JSON.stringify(before)) return;
  if (open) await markIncidentHandled(tx, { id: open.id, personId: null, handledAt: now });
  else if (handled.length > 0) {
    // Either side of now, or a clock moved back would hold the alert until it caught up.
    const recent = (at: string | null) => Math.abs(now.getTime() - Date.parse(at!)) < DAY_MS;
    if (handled.some((row) => recent(row.acknowledgedAt))) return;
    const raised = await tx
      .select({ at: incidents.detectedAt })
      .from(incidents)
      .where(eq(incidents.code, NOT_CHECKED));
    if (raised.some(({ at }) => recent(at))) return;
  }
  if (periods.length === 0) return;
  await recordIncidentOnce(tx, {
    origin: ORIGIN,
    error: new AppError(NOT_CHECKED, { periods }),
    severity: "warning",
    detectedAt: open ? new Date(open.detectedAt) : now,
  });
}
