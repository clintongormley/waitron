import { sql } from "drizzle-orm";
import { returnedRefundMatches, type Transaction } from "@waitron/db";
import type { ReturnRow } from "./handover-return.js";

export function repeatedOffCard(tx: Transaction, row: ReturnRow) {
  // A second card request can have its own provider key and pay out again.
  return (
    row.method !== "card" &&
    row.state === "completed" &&
    tx.all<ReturnRow>(sql`select * from refunds where sale_id = ${row.sale_id}
      and submission_id = ${row.submission_id} and fingerprint = ${row.fingerprint}
      and method = ${row.method} and state = 'completed'`)[0]
  );
}

/** The refund here that is the old box's refund `row`, at least one of them found at the card
 * provider: matched to it before, or with the same provider id, or, where the old box never learned
 * an id, of the same payment and amount and matched to no other. */
function foundFor(tx: Transaction, row: ReturnRow) {
  const same =
    row.provider_refund_ref === null
      ? sql`f.applied_amount + f.tip_amount = ${Number(row.applied_amount) + Number(row.tip_amount)}
          and f.id not in (select refund_id from returned_refund_matches)`
      : sql`f.provider_refund_ref = ${row.provider_refund_ref}`;
  return tx.all<{ id: string; matched: number }>(sql`
    select refund_id as id, 1 as matched from returned_refund_matches
      where returned_refund_id = ${row.id}
    union all select f.id, 0 from refunds f where 'payment_check' in (f.source, ${row.source})
      and f.node_id <> ${row.node_id} and f.provider = ${row.provider}
      and f.provider_payment_ref = ${row.provider_payment_ref} and ${same}`)[0];
}

/** Whether this box counts the returned refund's money under a row of its own. */
export const heldAnotherWay = (tx: Transaction, row: ReturnRow) =>
  Boolean(repeatedOffCard(tx, row)) || (row.method === "card" && foundFor(tx, row) !== undefined);

/** {@link heldAnotherWay}, recording which refund found at the card provider the old box's is. One
 * the old box had only found too is not recorded: the box that gave it can still come back. */
export async function matchedHere(tx: Transaction, row: ReturnRow): Promise<boolean> {
  if (row.method !== "card") return Boolean(repeatedOffCard(tx, row));
  const found = foundFor(tx, row);
  if (found && !found.matched && row.source !== "payment_check")
    await tx.insert(returnedRefundMatches).values({
      returnedRefundId: String(row.id),
      nodeId: String(row.node_id),
      refundId: found.id,
    });
  return found !== undefined;
}

/** Whether this box already counts the late refund's money, on the request itself or under its number. */
export const lateHere = (tx: Transaction, row: ReturnRow, first?: ReturnRow) =>
  Boolean(row.late_refund_of) &&
  tx.all(sql`select 1 from refunds f where (f.id = ${row.late_refund_of} and f.state = 'completed')
    or (f.id not in (${row.id}, ${row.late_refund_of}) and f.provider = ${row.provider}
      and f.provider_payment_ref = ${row.provider_payment_ref}
      and f.provider_refund_ref = ${row.provider_refund_ref ?? first?.provider_refund_ref ?? null})`)
    .length > 0;

// Only the confirmed refund moves money. Its failed request can hold the SumUp number.
export function splitRefunds(rows: ReturnRow[]) {
  const counted = rows.filter((r) => {
    if (r.state !== "failed" || !r.attested_by) return false;
    const late = rows.find((l) => l.late_refund_of === r.id && l.state === "completed");
    return late && late.sale_id === r.sale_id && late.tender_id === r.tender_id;
  });
  const unfiled = new Set<ReturnRow["id"]>();
  const refunds = rows
    .filter((r) => !counted.includes(r))
    .map(({ unfiled: pending, ...row }) => {
      if (pending) unfiled.add(row.id);
      return row;
    });
  return { counted, refunds, unfiled };
}
