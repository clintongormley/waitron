import type { UnsentDraft } from "../api/drafts-api.js";
import { worstBand, type TimingBand } from "@waitron/shared";
import type { TableState } from "../api/floor-api.js";
import { reminderDueAt } from "./release-reminder.js";

/**
 * Food waiting to be delivered comes first. The rest follow A757's order.
 */
export const PRECEDENCE = [
  "ready",
  "forgotten",
  "overdue",
  "unavailable",
  "fire",
  "calling",
  "allergy",
  "sat_down",
  "phone-order",
  "bill",
  "table-warning",
  "not-sent",
  "waiting",
  "clearing",
  "held",
  "nothing-needed",
  "reserved",
  "free",
] as const;

export type TableStateKind = (typeof PRECEDENCE)[number];

/** The worse of the table's own band and its `long_wait` signal's. */
export function lateBand(table: TableState): TimingBand {
  const longWait = table.signals.find((signal) => signal.kind === "long_wait");
  return worstBand([table.timingBand, longWait?.band ?? "fresh"]);
}

export type FloorTable = TableState & {
  orderWaiting?: boolean;
  floorPerson?: string;
  ownUnsent?: boolean | undefined;
};

export function draftMarkAt(table: FloorTable, draft: UnsentDraft): number {
  if (table.floorPerson === undefined || draft.ownerId === table.floorPerson)
    return table.ownUnsent === false ? Infinity : -Infinity;
  return Date.parse(draft.savedAt) + 60_000;
}

export function notSentAt(table: FloorTable): number {
  let at = table.ownUnsent ? -Infinity : Infinity;
  for (const draft of table.party?.unsentDrafts ?? []) at = Math.min(at, draftMarkAt(table, draft));
  return at;
}

/** Every state the table is in, in `PRECEDENCE` order. */
export function tableStates(table: FloorTable, now: number): TableStateKind[] {
  const has = (kind: TableState["signals"][number]["kind"]) =>
    table.signals.some((signal) => signal.kind === kind);
  const band = lateBand(table);
  const fire = table.party !== null && reminderDueAt(table.party.reminder) <= now;
  const active = new Set<TableStateKind>();
  if (band === "forgotten") active.add("forgotten");
  if (band === "overdue") active.add("overdue");
  if (has("held_unavailable")) active.add("unavailable");
  if (fire) active.add("fire");
  for (const kind of ["calling", "sat_down", "allergy"] as const) if (has(kind)) active.add(kind);
  if (table.orderWaiting) active.add("phone-order");
  if (has("bill_requested")) active.add("bill");
  if (has("ready") || table.readyToServe > 0) active.add("ready");
  if (has("no_order_yet") || has("quiet_table")) active.add("table-warning");
  if (notSentAt(table) <= now) active.add("not-sent");
  if (band === "warm") active.add("waiting");
  if (table.condition === "needs_clearing") active.add("clearing");
  if (has("held") && !fire) active.add("held");
  if (table.party !== null && active.size === 0) active.add("nothing-needed");
  if (table.nextReservation !== null) active.add("reserved");
  if (!table.orderWaiting && table.state === "free" && table.condition === "free")
    active.add("free");
  return PRECEDENCE.filter((kind) => active.has(kind));
}

/** A stable sort by `PRECEDENCE`; items with no kind go after every kind. */
export function byPrecedence<T>(
  items: readonly T[],
  kindOf: (item: T) => TableStateKind | undefined,
): T[] {
  const rank = (item: T) => {
    const kind = kindOf(item);
    return kind === undefined ? PRECEDENCE.length : PRECEDENCE.indexOf(kind);
  };
  return [...items].sort((a, b) => rank(a) - rank(b));
}
