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

export function normalized(table: string, row: ReturnRow, pendingRefund = false): ReturnRow {
  if (pendingRefund) {
    // Recovery may advance the receiver's outcome before a lost return answer is retried.
    const progress = [
      "state",
      "completed_at",
      "failed_at",
      "last_lookup_at",
      "last_lookup_answer",
      "counted",
      "next_retry_at",
      "provider_refund_ref",
      "provider_status",
      "attested_by",
      "attestation_note",
      "sent_at",
      "send_count",
      "refs_before_send",
    ];
    return Object.fromEntries(Object.entries(row).filter(([key]) => !progress.includes(key)));
  }
  if (table === "refunds" && row.state === "completed")
    return {
      ...row,
      completed_at: null,
      last_lookup_at: null,
      last_lookup_answer: null,
      sent_at: null,
      send_count: null,
      refs_before_send: null,
      ...(row.late_refund_of
        ? {
            created_at: null,
            provider_refund_ref: null,
            provider_status: null,
            attested_by: null,
            attestation_note: null,
          }
        : {}),
    };
  if (table === "sales") return { ...row, working_order_id: null, paper: null, lines: null };
  if (table === "tenders") return { ...row, bill_payment_id: null };
  if (table === "payments")
    return {
      ...row,
      bill_payment_id: null,
      reader_id: null,
      updated_at: null,
      state: ["captured", "partially_refunded", "refunded"].includes(String(row.state))
        ? "captured"
        : row.state!,
    };
  return row;
}

// The original must pass through the same count and review states on a copy taken mid-refund.
export function restoreReview(tx: Transaction, first: ReturnRow) {
  tx.run(sql`update refunds set state='failed', failed_at=${first.failed_at}, counted=1,
    attested_by=${first.attested_by}, sent_at=${first.sent_at}, send_count=${first.send_count}
    where id=${first.id} and state='pending' and sale_id=${first.sale_id}
      and tender_id=${first.tender_id} and fingerprint=${first.fingerprint}`);
  tx.run(sql`update refunds set reviewed_by=${first.reviewed_by}, reviewed_at=${first.reviewed_at},
    review_note=${first.review_note} where id=${first.id} and state='failed' and counted=1
    and reviewed_by is null and coalesce(provider_status,'pending')='pending'`);
}

// A review is an update to a counted request. A provider number can arrive after either decision.
export function beforeReview(row: ReturnRow) {
  return {
    ...row,
    state: "failed",
    completed_at: null,
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    ...(row.provider_status === "completed" && {
      provider_status: null,
      provider_refund_ref: null,
    }),
  };
}

export function restoreCompletion(tx: Transaction, row: ReturnRow) {
  if (row.provider_status === "completed") {
    restoreReview(tx, row);
    tx.run(sql`update refunds set state='completed', completed_at=${row.completed_at},
      provider_status='completed', provider_refund_ref=${row.provider_refund_ref} where id=${row.id}`);
  } else {
    tx.run(sql`update refunds set state='completed', completed_at=${row.completed_at},
      reviewed_by=${row.reviewed_by}, reviewed_at=${row.reviewed_at}, review_note=${row.review_note}
      where id=${row.id}`);
  }
}
