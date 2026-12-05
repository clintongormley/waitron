import type { Transaction } from "@waitron/db";
import { mergeMembers } from "./floor-today-merges.js";
import { enqueueMovedSlipsFor } from "./kitchen-ticket-moves.js";
import { readPartiesSentWork, readSentWorkAt, type SentWork } from "./kitchen-ticket-paper.js";
import type { TradingContext } from "./trading-context.js";

// Function declarations and types only: this module sits in import loops, so top-level code
// calling an import could run first.

/** Set by a caller that tells the kitchen itself once its work is done. */
export type SlipsLater = object;

/**
 * Whose sent work a write may move: the parties at `tables` (and the orders delivered to them),
 * widened by the merge members of `groupsOf`; `parties` and the orders delivered to `deliveredTo`;
 * or `later`, an outer call that snapshots and tells the kitchen itself.
 */
export type MovedSlipsReach =
  | { tables: readonly string[]; groupsOf?: readonly string[] }
  | { parties: readonly string[]; deliveredTo?: readonly string[] }
  | { later: SlipsLater };

/**
 * Reads the sent work `reach` names, runs `write`, then queues a MOVED slip for whatever of it
 * moved. A `null` reach runs `write` and queues nothing. The `SlipsLater` handed to `write` is
 * for inner calls to report into; a `null` reach's must not be passed down, or inner actions
 * stop telling the kitchen and nothing queues their slips.
 */
export async function withMovedSlips<T>(
  tx: Transaction,
  cfg: TradingContext,
  reach: MovedSlipsReach | null,
  write: (slips: SlipsLater) => Promise<T>,
): Promise<T> {
  if (reach !== null && "later" in reach) return write(reach.later);
  const before = reach === null ? null : await sentWorkIn(tx, reach);
  const slips: SlipsLater = {};
  const result = await write(slips);
  if (before !== null) await enqueueMovedSlipsFor(tx, cfg, before);
  return result;
}

async function sentWorkIn(
  tx: Transaction,
  reach: Exclude<MovedSlipsReach, { later: SlipsLater }>,
): Promise<Map<string, SentWork>> {
  if ("parties" in reach) return readPartiesSentWork(tx, reach.parties, reach.deliveredTo);
  const tables = new Set(reach.tables);
  for (const id of reach.groupsOf ?? []) {
    for (const member of await mergeMembers(tx, id)) tables.add(member);
  }
  return readSentWorkAt(tx, [...tables]);
}
