import { sql } from "drizzle-orm";
import { correctivesOf, returnedRefundMatches, type Transaction } from "@waitron/db";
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
      ...(row.late_refund_of ? { created_at: null, provider_refund_ref: null } : {}),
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

/** Whether two boxes' rows are one payment: no column both have filled in differs, leaving aside what
 * {@link normalized} ignores, the card's details and the times the answer was heard. */
export function samePayment(own: ReturnRow, row: ReturnRow) {
  const [here, there] = [normalized("payments", own), normalized("payments", row)];
  const differ = (key: string) =>
    here[key] !== null && there[key] !== null && here[key] !== there[key];
  const heard = /^(card_|settled_at$|provider_checkout_started_at$)/;
  return !Object.keys(there).some((key) => !heard.test(key) && differ(key));
}

/** Finishes a payment still under way here with the old box's answer. Until then `external_ref` can be
 * a number that is not the charge's, and the amount is what was asked for. `sale_id` stays as it is
 * here: the server links the card to a receipt only while it is null. This box may not know who settled
 * it. An update refused because another payment here holds the charge's number changes nothing. */
export async function finishPayment(tx: Transaction, own: ReturnRow, row: ReturnRow) {
  if (own.state !== "attempting" && own.state !== "initiated") return;
  const amount = row.requested_amount ?? row.amount!;
  const asked = { ...row, state: own.state, amount, requested_amount: null, external_ref: null };
  if (!samePayment(own, asked)) return;
  const ours = /^(sale_id|reader_id|bill_payment_id|resolved_by|hold_decided_by)$/;
  const columns = Object.entries(row)
    .filter(([key, value]) => value !== null && !ours.test(key))
    .map(([key, value]) => sql`${sql.identifier(key)} = ${value}`);
  const set = sql.join(columns, sql`, `);
  await tx.execute(sql`update or ignore payments set ${set} where id = ${row.id}`);
}

/** Of `tenders`, those whose bill payment this box does not count on another receipt. */
export const notOnAnotherReceipt = (tx: Transaction, tenders: ReturnRow[]) =>
  tenders.filter(
    (row) =>
      tx.all(sql`select 1 from tenders where bill_payment_id = ${row.bill_payment_id!}
        and sale_id <> ${row.sale_id}`).length === 0,
  );

/** Ends as filed each correction open here whose refund the old box completed too, once another box's
 * correction of the same invoice is back, of the same amount or leaving no refund of that invoice
 * uncorrected; nothing else ties the two. This box can hold that refund as a late one of the request it
 * counted as failed. `refunds` came in this batch, and one of them this box completed too is recorded
 * for the batches after it. A late refund's correction not ended so is closed once any correction of
 * its invoice is back. */
export function endCorrectionsFiledThere(tx: Transaction, refunds: ReturnRow[], now: Date) {
  const completed = refunds.filter(({ state }) => state === "completed").map(({ id }) => id);
  const came = sql`(select value from json_each(${JSON.stringify(completed)}))`;
  tx.run(sql`insert into returned_refund_matches (returned_refund_id, node_id, refund_id)
    select iif(r.id in ${came}, r.id, r.late_refund_of), r.node_id, r.id from refunds r
      join invoice_correction_refunds l on l.tender_refund_id = r.id
      join invoice_corrections c on c.id = l.invoice_correction_id and c.state = 'open'
    where (r.id in ${came} or r.late_refund_of in ${came}) and r.state = 'completed'
    on conflict do nothing`);
  const original = sql`invoice_corrections.original_sale_id`;
  const uncorrected = sql`(select coalesce(sum(b.applied_amount), 0) from refunds b
      where b.sale_id = ${original} and b.state = 'completed')
    + (select sum(o.total) from sales o where ${correctivesOf(sql`o`, original)})`;
  const theirs = sql`(select min(s.id) from sales s join returned_rows b on b.row_id = s.id
    where ${correctivesOf(sql`s`, original)}
      and (s.total = -invoice_corrections.gross or ${uncorrected} = 0)
      and not exists (select 1 from invoice_corrections f where f.corrective_sale_id = s.id))`;
  const known = sql`(select value from json_each(${JSON.stringify(completed)})
    union all select returned_refund_id from returned_refund_matches)`;
  tx.run(sql`update invoice_corrections
    set state = 'filed', corrective_sale_id = ${theirs}, ended_at = ${now.toISOString()}
    where state = 'open' and ${theirs} is not null and exists (
      select 1 from invoice_correction_refunds l join refunds r on r.id = l.tender_refund_id
      where l.invoice_correction_id = invoice_corrections.id
        and (r.id in ${known} or r.late_refund_of in ${known}))`);
  // Closed names a person: the one who asked for the refund, as when a card refund fails. A late refund
  // always has one.
  tx.run(sql`update invoice_corrections
    set state = 'closed', ended_by = requested_by, ended_at = ${now.toISOString()}
    where state = 'open'
      and exists (select 1 from sales o join returned_rows b on b.row_id = o.id
        where ${correctivesOf(sql`o`, original)})
      and exists (select 1 from invoice_correction_refunds l join refunds r on r.id = l.tender_refund_id
        where l.invoice_correction_id = invoice_corrections.id and r.late_refund_of is not null)`);
}
