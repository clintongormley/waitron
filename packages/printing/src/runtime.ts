import { sql, type SQL } from "drizzle-orm";
import { claimRows, nowIso, type Transaction } from "@waitron/db";
import {
  isPrintSendFailureCode,
  printSendFailureCode,
  type PrintSendFailureCode,
  type PrintTransport,
  type PrinterTarget,
  type Transport,
} from "@waitron/print-agent";

/** Jobs handled per demo delivery pass. */
export const PULL_BATCH_LIMIT = 50;

export const PRINT_JOB_DAY_CLOSED = "print_job.day_closed";
export const MAX_DELIVERY_ATTEMPTS = 5;
const PRINT_RETRY_WAITS_MS = [5_000, 15_000, 30_000, 60_000] as const;
export const PRINT_RETRY_MAX_WAIT_MS = Math.max(...PRINT_RETRY_WAITS_MS);

/** A lost document report may reprint rather than drop a ticket; an uncertain drawer pulse must
 * not be repeated automatically. */
export const PRINT_JOB_LEASE_MS = 60_000;

/** The failures that left no paper: the try never reached its printer. */
export const NEVER_CONNECTED: readonly PrintSendFailureCode[] = [
  "print_job.could_not_connect",
  "print_job.connection_refused",
];

export const DRAWER_QUEUE_WAIT_MS = 30_000;

export interface AgentRuntimeDeps {
  tx: Transaction;
  /** Not an eligibility filter: it is stamped into `claimed_by`, and only the claimer may report. */
  agentId: string;
  /** The device keys (USB serials, Bluetooth MACs) the agent reports it can deliver a job to now
   * (its `visible` list). A usb/bluetooth printer is eligible only when its `local_key` is one of
   * these. */
  visibleKeys: string[];
  transport: Transport;
}

export interface AgentRunResult {
  /** Jobs claimed this batch. */
  claimed: number;
  /** Of those, delivered (marked `done`). */
  delivered: number;
  /** Of those, failed (marked `failed`, attempts bumped). */
  failed: number;
}

/** A `type`, not an `interface`, so it satisfies `claimRows`'s `Record<string, unknown>` constraint. */
export type ClaimedJob = {
  id: string;
  printer_id: string;
  payload: Buffer;
  transport: PrintTransport;
  host: string | null;
  port: number | null;
  local_key: string | null;
};

export type JobOutcome = { status: "done" } | { status: "failed"; error: string };

/** The claim stamp, and the predicate, against the alias `j`, that a job is due now. */
function dueNow({ waitForRetry }: { waitForRetry: boolean }) {
  // `claimed_at` is text, so `<` is a string comparison, a correct time order only for the
  // `toISOString()` spelling `nowIso` writes; the cutoff is computed here to keep one spelling. Stamp
  // and cutoff read the clock of the one process that holds the venue file.
  const claimedAt = nowIso();
  const leaseCutoff = new Date(Date.parse(claimedAt) - PRINT_JOB_LEASE_MS).toISOString();
  // A claim further ahead than the lease was stamped before the clock stepped back.
  const leaseAhead = new Date(Date.parse(claimedAt) + PRINT_JOB_LEASE_MS).toISOString();
  const retryAhead = new Date(Date.parse(claimedAt) + PRINT_RETRY_MAX_WAIT_MS).toISOString();
  return {
    claimedAt,
    leaseCutoff,
    leaseAhead,
    retryAhead,
    due: sql`(
        (j.status = 'queued' and (j.next_attempt_at is null or j.next_attempt_at <= ${claimedAt}
          or j.next_attempt_at > ${retryAhead}))
        or (j.kind = 'document' and j.status = 'failed' and j.attempts < ${MAX_DELIVERY_ATTEMPTS}
            ${
              waitForRetry
                ? sql`and (j.next_attempt_at is null or j.next_attempt_at <= ${claimedAt}
                 or j.next_attempt_at > ${retryAhead})`
                : sql``
            })
        or (j.status = 'printing'
            and (j.claimed_at is null or j.claimed_at < ${leaseCutoff}
                 or j.claimed_at > ${leaseAhead}))
      )`,
  };
}

async function endStaleDrawerJobs(tx: Transaction): Promise<void> {
  const now = Date.parse(nowIso());
  const queueCutoff = new Date(now - DRAWER_QUEUE_WAIT_MS).toISOString();
  const queueAhead = new Date(now + DRAWER_QUEUE_WAIT_MS).toISOString();
  const claimCutoff = new Date(now - PRINT_JOB_LEASE_MS).toISOString();
  const claimAhead = new Date(now + PRINT_JOB_LEASE_MS).toISOString();
  await tx.execute(sql`
    update print_jobs as j
    set status = 'failed', last_error = case when j.status = 'queued'
      then 'print_job.drawer_expired' else 'print_job.drawer_outcome_unknown' end
    where j.id in (
      select pending.id from printers p
      cross join print_jobs pending indexed by print_jobs_pull_idx
      where p.kind = 'receipt' and pending.printer_id = p.id and p.deleted_at is null
        and pending.status in ('queued', 'printing') and pending.kind = 'drawer'
        and ((pending.status = 'queued'
              and (pending.created_at <= ${queueCutoff} or pending.created_at > ${queueAhead}))
          or (pending.status = 'printing'
              and (pending.claimed_at is null or pending.claimed_at <= ${claimCutoff}
                   or pending.claimed_at > ${claimAhead}))))`);
}

function kitchenPaper(table: SQL) {
  return sql`(${table}.kind = 'document' and (${table}.printout_kind is 'kitchen_notice'
    or coalesce(json_extract(${table}.reprint_document, '$.builder') in ('kitchen_ticket', 'correction_slip'), false)))`;
}

// A kitchen retry beyond the cap retains its deadline throughout the claim.
// Day close clears that deadline while the agent still has time to report.
const closedKitchenClaim = sql`(attempts >= ${MAX_DELIVERY_ATTEMPTS} and next_attempt_at is null
  and ${kitchenPaper(sql`print_jobs`)})`;

export function endKitchenPaperBefore(tx: Transaction, dayStart: Date) {
  const { leaseCutoff, leaseAhead } = dueNow({ waitForRetry: true });
  tx.run(sql`
    update print_jobs indexed by print_jobs_pull_idx set
      status = case when status = 'printing' and claimed_at between ${leaseCutoff} and ${leaseAhead}
        then 'printing' else 'failed' end, last_error = ${PRINT_JOB_DAY_CLOSED}, attempts = max(attempts, ${MAX_DELIVERY_ATTEMPTS}),
      next_attempt_at = null
    where printer_id in (select id from printers where kind = 'receipt')
      and status in ('queued', 'printing', 'failed')
      and (status <> 'failed' or attempts < ${MAX_DELIVERY_ATTEMPTS})
      and created_at < ${dayStart.toISOString()}
      and coalesce((
        select min((w.status in ('settled', 'abandoned') or exists (
          select 1 from unpaid_departures d where d.working_order_id = w.id
        )) and coalesce(w.trusted_opened_at, print_jobs.created_at) < ${dayStart.toISOString()})
        from working_orders w where w.id in (
          select working_order_id from kitchen_print_jobs
          where print_job_id = coalesce(print_jobs.resend_of, print_jobs.id)
          union all
          select l.working_order_id from kitchen_print_job_lines k
          join working_order_lines l on l.id = k.working_order_line_id
          where k.print_job_id = coalesce(print_jobs.resend_of, print_jobs.id)
          union all
          select id from working_orders where order_number in (
            select value from json_each(print_jobs.reprint_document, '$.input.orderNumbers')
            union all select json_extract(print_jobs.reprint_document, '$.slip.orderNumber')
            union all select json_extract(print_jobs.reprint_document, '$.input.orderNumber')
            union all select json_extract(print_jobs.reprint_document, '$.input.fromNumber')
            union all select json_extract(print_jobs.reprint_document, '$.input.toNumber')
          )
        )
      ), true)
      and ${kitchenPaper(sql`print_jobs`)}`);
}

/** Remote callers must commit this claim before sending its payload. */
export async function claimPrintJobs(
  tx: Transaction,
  agentId: string,
  ctx: {
    visibleKeys: string[];
    printerId?: string;
    /** Includes due invoice receipts; the caller must attach their token in this transaction. */
    invoiceReceiptsAt?: string;
    /** A receipt queued later than this was queued before the clock stepped back, and is due too. */
    invoiceReceiptsAheadAt?: string;
    skipFinished?: (tx: Transaction, ids: string[]) => Promise<Set<string>>;
  },
): Promise<ClaimedJob[]> {
  await endStaleDrawerJobs(tx);
  const { claimedAt, leaseCutoff, leaseAhead, retryAhead, due } = dueNow({ waitForRetry: true });
  tx.run(sql`
    update print_jobs indexed by print_jobs_pull_idx set status = 'failed'
    where printer_id in (select id from printers where kind = 'receipt') and status = 'printing'
      and (claimed_at is null or claimed_at < ${leaseCutoff} or claimed_at > ${leaseAhead})
      and ${closedKitchenClaim}`);
  const usbBt =
    ctx.visibleKeys.length > 0
      ? sql`(p.transport in ('usb','bluetooth') and p.local_key in ${ctx.visibleKeys})`
      : sql`false`;
  const invoiceDue = (jobId: SQL, createdAt: SQL) => sql`(
    not exists (select 1 from invoice_deliveries d where d.print_job_id = ${jobId})
    or ${
      ctx.invoiceReceiptsAt === undefined
        ? sql`false`
        : sql`exists (
      select 1 from invoice_deliveries d where d.print_job_id = ${jobId}
        and d.status = 'queued'
        and (${createdAt} <= ${ctx.invoiceReceiptsAt}${
          ctx.invoiceReceiptsAheadAt === undefined
            ? sql``
            : sql` or ${createdAt} > ${ctx.invoiceReceiptsAheadAt}`
        }))`
    }
  )`;
  // Keep completed history outside the index ranges, including after planner statistics change.
  let claimable = sql`j.id in (
        with visible as materialized (
          select p.id from printers p where p.kind = 'receipt'
          and p.active = true
          and (p.transport = 'network_tcp' or ${usbBt})
          ${ctx.printerId === undefined ? sql`` : sql`and p.id = ${ctx.printerId}`}
        ), blockers as materialized (
          select k.printer_id, k.status, k.created_at, k.rowid as position
          from visible p cross join print_jobs k indexed by print_jobs_pull_idx
          where k.printer_id = p.id
            and k.status in ('printing', 'queued')
            and ((k.status = 'printing' and k.claimed_at between ${leaseCutoff} and ${leaseAhead})
              or (k.status = 'queued' and k.next_attempt_at > ${claimedAt} and k.next_attempt_at <= ${retryAhead}))
            and ${kitchenPaper(sql`k`)}
        )
        select pending.id from visible p
        cross join print_jobs pending indexed by print_jobs_pull_idx
        where pending.printer_id = p.id
          and pending.status in ('queued', 'failed', 'printing')
          and (not ${kitchenPaper(sql`pending`)} or not exists (
            select 1 from blockers b where b.printer_id = pending.printer_id
              and (b.status = 'printing' or (b.created_at, b.position) < (pending.created_at, pending.rowid))
          ))
      )
      and ${invoiceDue(sql`j.id`, sql`j.created_at`)}
      and (j.kind = 'document' or j.status = 'queued')
      and ${due}
      and (j.kind <> 'document' or not exists (
        select 1 from print_jobs w indexed by print_jobs_pull_idx
        where w.printer_id = j.printer_id and w.kind = 'document' and w.status = 'failed'
          and w.attempts < ${MAX_DELIVERY_ATTEMPTS}
          and w.next_attempt_at > ${claimedAt} and w.next_attempt_at <= ${retryAhead}
          and (w.printout_kind is not 'equipment_label' or j.printout_kind is 'equipment_label')
          and (w.created_at < j.created_at or (w.created_at = j.created_at and w.rowid < j.rowid))
          and ${invoiceDue(sql`w.id`, sql`w.created_at`)}
      ))`;
  const order = sql`j.printout_kind is 'equipment_label', case when j.status = 'failed' or exists (
        select 1 from print_jobs f indexed by print_jobs_pull_idx
        where f.printer_id = j.printer_id and f.kind = 'document'
          and f.status = 'failed' and f.attempts < ${MAX_DELIVERY_ATTEMPTS}
          and (f.created_at < j.created_at or (f.created_at = j.created_at and f.rowid < j.rowid))
          and ${invoiceDue(sql`f.id`, sql`f.created_at`)}
      ) then 1 else 0 end, j.created_at, j.rowid`;
  if (ctx.skipFinished) {
    const ids = tx
      .execute<{ id: string }>(
        sql`
      select j.id from print_jobs j where ${claimable} order by ${order} limit 1024
    `,
      )
      .rows.map((row) => row.id);
    if (!ids.length) return [];
    const skipped = await ctx.skipFinished(tx, ids);
    const first = ids.find((id) => !skipped.has(id));
    if (first === undefined) return [];
    claimable = sql`j.id = ${first}`;
  }
  return claimRows<ClaimedJob>(tx, {
    table: "print_jobs",
    key: "id",
    claimable,
    order: ctx.skipFinished ? sql`j.id` : order,
    limit: 1,
    // A later connection refusal cannot rule out paper from an earlier uncertain send.
    set: sql`status = 'printing', claimed_at = ${claimedAt}, claimed_by = ${agentId},
      reprint_document = case when status in ('printing', 'failed')
        and json_extract(reprint_document, '$.builder') = 'kitchen_ticket'
          or receipt_copy = 0 and (status = 'printing' or status = 'failed' and coalesce(last_delivery_failure
            not in ${NEVER_CONNECTED}, true))
        then json_set(coalesce(reprint_document, '{}'), '$.mayHavePrinted', json('true')) else reprint_document end`,
    // Correlated subqueries: SQLite refuses a RETURNING column from a table an `UPDATE … FROM` joins.
    returning: sql`print_jobs.id, print_jobs.printer_id, print_jobs.payload,
      (select transport from printers where printers.id = print_jobs.printer_id and printers.kind = 'receipt') as transport,
      (select host from printers where printers.id = print_jobs.printer_id and printers.kind = 'receipt') as host,
      (select port from printers where printers.id = print_jobs.printer_id and printers.kind = 'receipt') as port,
      (select local_key from printers where printers.id = print_jobs.printer_id and printers.kind = 'receipt') as local_key`,
  });
}

/** Invoice receipts report through their token-checking adapter. */
export async function reportPrintJob(
  tx: Transaction,
  input: { agentId: string; jobId: string; outcome: JobOutcome },
): Promise<{ updated: boolean }> {
  const { agentId, jobId, outcome } = input;
  const now = nowIso();
  const retryTimes = PRINT_RETRY_WAITS_MS.map(
    (wait, attempt) => sql`when ${attempt} then ${new Date(Date.parse(now) + wait).toISOString()}`,
  );
  const retryKitchen =
    outcome.status === "failed" &&
    (outcome.error === "print_job.could_not_connect" ||
      outcome.error === "print_job.connection_refused")
      ? sql`(${kitchenPaper(sql`print_jobs`)} and not ${closedKitchenClaim})`
      : sql`false`;
  const setClause =
    outcome.status === "done"
      ? sql`status = 'done', delivered_at = ${now}, next_attempt_at = null`
      : sql`status = case when ${retryKitchen} then 'queued' else 'failed' end,
        last_error = case when ${closedKitchenClaim} then ${PRINT_JOB_DAY_CLOSED} else ${outcome.error} end, attempts = print_jobs.attempts + 1,
        last_delivery_failure = case when print_jobs.kind = 'document' then
          ${isPrintSendFailureCode(outcome.error) ? outcome.error : "print_job.delivery_failed"}
        end,
        last_delivery_failure_at = case when print_jobs.kind = 'document' then ${now} end,
        next_attempt_at = case when print_jobs.kind = 'document' then
          case print_jobs.attempts ${sql.join(retryTimes, sql` `)}
            else case when ${retryKitchen} then ${new Date(Date.parse(now) + PRINT_RETRY_MAX_WAIT_MS).toISOString()} end
          end
        end`;
  const result = await tx.execute<{ id: string }>(sql`
    update print_jobs set ${setClause}
    where print_jobs.id = ${jobId}
      and print_jobs.status = 'printing'
      and print_jobs.claimed_by = ${agentId}
      and not exists (select 1 from invoice_deliveries d where d.print_job_id = print_jobs.id)
    returning print_jobs.id`);
  return { updated: result.rows.length > 0 };
}

export async function runAgentOnce(deps: AgentRuntimeDeps): Promise<AgentRunResult> {
  const { tx, agentId, visibleKeys, transport } = deps;

  const claimed = await claimPrintJobs(tx, agentId, { visibleKeys });

  let delivered = 0;
  let failed = 0;
  for (const job of claimed) {
    const target: PrinterTarget = {
      id: job.printer_id,
      transport: job.transport,
      host: job.host,
      port: job.port,
      devicePath: job.local_key,
    };
    // Only the send is inside the `try`: a refused `done` report is not a delivery failure, so it
    // must not use up an attempt or record a printer error.
    try {
      // `ClaimedJob.payload` is typed `Buffer`, but this raw read delivers a plain `Uint8Array`
      // (measured 2026-09-22).
      await transport.send(target, new Uint8Array(job.payload));
    } catch (error) {
      await reportPrintJob(tx, {
        agentId,
        jobId: job.id,
        outcome: { status: "failed", error: printSendFailureCode(error) },
      });
      failed += 1;
      continue;
    }
    await reportPrintJob(tx, { agentId, jobId: job.id, outcome: { status: "done" } });
    delivered += 1;
  }
  return { claimed: claimed.length, delivered, failed };
}
