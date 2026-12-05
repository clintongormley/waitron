import "./errors.js";
import {
  type Transaction,
  kitchenPrintJobLines,
  workingOrderLines,
  ticketItems,
  printJobs,
  kitchenPrintJobs,
  kitchenStations,
  workingOrders,
  parties,
  readStationPrinterPairs,
} from "@waitron/db";
import { compareStationNames, AppError } from "@waitron/shared";
import { sql, eq, and, type SQL, ne, or, inArray, gte, not, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { inIds } from "./in-ids.js";
import { queuedSinceFiredHere } from "./kitchen-ticket-state.js";
import { readReprintTargets } from "./kitchen-ticket-reprint.js";
import { partyFamily } from "./parties.js";
import {
  JOBS_WAITING_MS,
  givenUpJob,
  UNPRINTED_STATUSES,
  printedOrResent,
  printJobInTrouble,
} from "./print-job-trouble.js";

/** A kitchen ticket for a bill and station not printed after `JOBS_WAITING_MS`, or given up on. */
export interface PrintProblem {
  workingOrderId: string;
  stationId: string;
  stationName: string;
  /** When the oldest such ticket was queued. */
  since: string;
  printerIds: string[];
  lineIds: string[];
  reprinting?: true;
}

interface KitchenProblemLink {
  printJobId: string;
  workingOrderId: string;
  stationId: string;
  printerId: string;
}
/** Moved dishes need their own later paper; a copied bill link is never itself a Reprint. */
async function readTicketPaper(tx: Transaction, links: readonly { printJobId: string }[]) {
  if (links.length === 0) return;
  const lines = await tx
    .select({
      printJobId: kitchenPrintJobLines.printJobId,
      lineId: workingOrderLines.id,
      workingOrderId: workingOrderLines.workingOrderId,
      stationId: ticketItems.stationId,
      queued: sql<number>`${printJobs}.rowid`,
    })
    .from(kitchenPrintJobLines)
    .innerJoin(printJobs, eq(printJobs.id, kitchenPrintJobLines.printJobId))
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, kitchenPrintJobLines.workingOrderLineId))
    .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      inIds(kitchenPrintJobLines.printJobId, [...new Set(links.map((row) => row.printJobId))]),
    );
  const reprints =
    lines.length === 0
      ? []
      : await tx
          .select({
            lineId: kitchenPrintJobLines.workingOrderLineId,
            stationId: kitchenPrintJobs.stationId,
            printerId: printJobs.printerId,
            queued: sql<number>`${printJobs}.rowid`,
          })
          .from(kitchenPrintJobLines)
          .innerJoin(
            kitchenPrintJobs,
            eq(kitchenPrintJobs.printJobId, kitchenPrintJobLines.printJobId),
          )
          .innerJoin(printJobs, eq(printJobs.id, kitchenPrintJobLines.printJobId))
          .where(
            and(
              inIds(kitchenPrintJobLines.workingOrderLineId, [
                ...new Set(lines.map((row) => row.lineId)),
              ]),
              eq(kitchenPrintJobs.reprint, true),
              printedOrResent(printJobs),
            ),
          );
  const latest = new Map<string, number>();
  for (const row of reprints) {
    const key = `${row.lineId}|${row.stationId}|${row.printerId}`;
    latest.set(key, Math.max(latest.get(key) ?? 0, row.queued));
  }
  const relevant = new Map<string, typeof lines>();
  for (const row of lines) {
    for (const key of [
      `${row.printJobId}|${row.workingOrderId}|${row.stationId}`,
      `${row.printJobId}|${row.stationId}`,
    ]) {
      const own = relevant.get(key);
      if (own === undefined) relevant.set(key, [row]);
      else own.push(row);
    }
  }
  const ownLines = (link: KitchenProblemLink) =>
    relevant.get(`${link.printJobId}|${link.workingOrderId}|${link.stationId}`);
  const wasReprinted = (row: (typeof lines)[number], printerId: string) =>
    (latest.get(`${row.lineId}|${row.stationId}|${printerId}`) ?? 0) > row.queued;
  return {
    printed(link: KitchenProblemLink): boolean {
      const carried = ownLines(link) ?? relevant.get(`${link.printJobId}|${link.stationId}`);
      return carried !== undefined && carried.every((row) => wasReprinted(row, link.printerId));
    },
    unprintedLineIds(link: KitchenProblemLink): string[] {
      return (ownLines(link) ?? [])
        .filter((row) => !wasReprinted(row, link.printerId))
        .map((row) => row.lineId);
    },
  };
}
const resend = alias(printJobs, "printed_resend");
/**
 * For each of `lineIds`, by line and station, the printers whose paper carried it there since it
 * was fired or moved there: the ticket's own printer once it printed, and a printed resend's.
 */
async function readPrintedLines(tx: Transaction, lineIds: readonly string[]) {
  if (lineIds.length === 0) return undefined;
  const rows = await tx
    .select({
      lineId: kitchenPrintJobLines.workingOrderLineId,
      stationId: kitchenPrintJobs.stationId,
      printerId: printJobs.printerId,
      done: sql<number>`${printJobs.status} = 'done'`,
      resentTo: resend.printerId,
    })
    .from(kitchenPrintJobLines)
    .innerJoin(kitchenPrintJobs, eq(kitchenPrintJobs.printJobId, kitchenPrintJobLines.printJobId))
    .innerJoin(printJobs, eq(printJobs.id, kitchenPrintJobLines.printJobId))
    .innerJoin(
      ticketItems,
      and(
        eq(ticketItems.workingOrderLineId, kitchenPrintJobLines.workingOrderLineId),
        eq(ticketItems.stationId, kitchenPrintJobs.stationId),
      ),
    )
    .leftJoin(resend, and(eq(resend.resendOf, printJobs.id), eq(resend.status, "done")))
    .where(
      and(
        inIds(kitchenPrintJobLines.workingOrderLineId, [...new Set(lineIds)]),
        or(eq(printJobs.status, "done"), isNotNull(resend.id)),
        queuedSinceFiredHere(),
      ),
    );
  if (rows.length === 0) return undefined;
  const stations = new Map<string, number>();
  for (const { printerId } of await readStationPrinterPairs(tx, { activeStationsOnly: true }))
    stations.set(printerId, (stations.get(printerId) ?? 0) + 1);
  const printers = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = `${row.lineId}|${row.stationId}`;
    const own = printers.get(key) ?? new Set<string>();
    if (row.done) own.add(row.printerId);
    if (row.resentTo !== null) own.add(row.resentTo);
    printers.set(key, own);
  }
  return {
    /**
     * A printer on at least one switched-on station, and on fewer of them than `printerId`, printed
     * every one of `lineIds` there.
     */
    byNarrowerPrinter(stationId: string, printerId: string, lineIds: readonly string[]) {
      const serves = (id: string) => stations.get(id) ?? Infinity;
      return (
        lineIds.length > 0 &&
        lineIds.every((lineId) =>
          [...(printers.get(`${lineId}|${stationId}`) ?? [])].some(
            (other) => serves(other) < serves(printerId),
          ),
        )
      );
    },
  };
}
/**
 * Same-bill coverage uses link order; moved-dish coverage uses original job order.
 * `stationCard` leaves out a failed ticket whose every unprinted dish has printed paper there, since
 * it was fired or moved there, from a printer serving fewer stations than the failed ticket's (a
 * station's own printer beside the pass's). The table keeps the problem to offer Reprint.
 */
async function readPrintProblems(
  tx: Transaction,
  scope: SQL,
  now: Date,
  { includeWaiting = false, stationCard = false } = {},
) {
  const clock = now.getTime();
  const troubled = printJobInTrouble(now);
  const printedReprint = and(eq(kitchenPrintJobs.reprint, true), printedOrResent(printJobs));
  const fresh = and(
    inArray(printJobs.status, UNPRINTED_STATUSES),
    not(givenUpJob),
    gte(printJobs.createdAt, new Date(clock - JOBS_WAITING_MS).toISOString()),
  );
  const rows = await tx
    .select({
      workingOrderId: kitchenPrintJobs.workingOrderId,
      stationId: kitchenPrintJobs.stationId,
      stationName: kitchenStations.name,
      printJobId: printJobs.id,
      printerId: printJobs.printerId,
      createdAt: printJobs.createdAt,
      queued: sql<number>`${kitchenPrintJobs}.rowid`,
      troubled: sql<number>`${troubled}`,
      printed: sql<number>`${printedReprint}`,
      reprint: kitchenPrintJobs.reprint,
      status: printJobs.status,
    })
    .from(kitchenPrintJobs)
    .innerJoin(printJobs, eq(printJobs.id, kitchenPrintJobs.printJobId))
    .innerJoin(workingOrders, eq(workingOrders.id, kitchenPrintJobs.workingOrderId))
    .innerJoin(kitchenStations, eq(kitchenStations.id, kitchenPrintJobs.stationId))
    .where(
      and(
        scope,
        ne(workingOrders.status, "abandoned"),
        or(troubled, printedReprint, includeWaiting ? fresh : undefined),
      ),
    );

  const key = (row: { workingOrderId: string; stationId: string }) =>
    `${row.workingOrderId}|${row.stationId}`;
  const printerKey = (row: { workingOrderId: string; stationId: string; printerId: string }) =>
    `${key(row)}|${row.printerId}`;
  const lastReprinted = new Map<string, number>();
  const lastReprinting = new Map<string, number>();
  let deadline = Infinity;
  for (const row of rows) {
    if (row.troubled) continue;
    const match = printerKey(row);
    if (row.printed) {
      lastReprinted.set(match, Math.max(lastReprinted.get(match) ?? 0, row.queued));
      continue;
    }
    // Trouble starts strictly after JOBS_WAITING_MS.
    deadline = Math.min(deadline, Date.parse(row.createdAt) + JOBS_WAITING_MS + 1);
    if (row.reprint && (row.status === "queued" || row.status === "printing"))
      lastReprinting.set(match, Math.max(lastReprinting.get(match) ?? 0, row.queued));
  }
  const nextPrintCheckInMs = Number.isFinite(deadline) ? deadline - clock : null;
  const uncleared = rows.filter((row) => {
    if (!row.troubled) return false;
    const reprinted = lastReprinted.get(printerKey(row));
    return reprinted === undefined || reprinted <= row.queued;
  });
  if (uncleared.length === 0) return { printProblems: [], nextPrintCheckInMs };
  const paper = (await readTicketPaper(tx, uncleared))!;
  const targets = await readReprintTargets(tx, [
    ...new Set(uncleared.map((row) => row.workingOrderId)),
  ]);
  const printedLines = stationCard
    ? await readPrintedLines(
        tx,
        uncleared.flatMap((row) => paper.unprintedLineIds(row)),
      )
    : undefined;
  const problems = new Map<string, PrintProblem>();
  for (const row of uncleared) {
    if (paper.printed(row)) continue;
    if (!targets.get(row.workingOrderId)!.has(`${row.printerId}|${row.stationId}`)) continue;
    const lineIds = paper.unprintedLineIds(row);
    if (printedLines?.byNarrowerPrinter(row.stationId, row.printerId, lineIds)) continue;
    const reprinting = (lastReprinting.get(printerKey(row)) ?? 0) > row.queued;
    const problemKey = `${key(row)}|${reprinting}`;
    const known = problems.get(problemKey);
    if (known === undefined) {
      problems.set(problemKey, {
        workingOrderId: row.workingOrderId,
        stationId: row.stationId,
        stationName: row.stationName,
        since: row.createdAt,
        printerIds: [row.printerId],
        lineIds,
        ...(reprinting ? { reprinting: true } : {}),
      });
    } else {
      if (row.createdAt < known.since) known.since = row.createdAt;
      if (!known.printerIds.includes(row.printerId)) known.printerIds.push(row.printerId);
      known.lineIds = [...new Set([...known.lineIds, ...lineIds])];
    }
  }
  const printProblems = [...problems.values()].sort(
    (a, b) =>
      a.since.localeCompare(b.since) ||
      compareStationNames(a.stationName, b.stationName) ||
      a.workingOrderId.localeCompare(b.workingOrderId),
  );
  return { printProblems, nextPrintCheckInMs };
}
/** Return the IDs of jobs the printer alert can omit. A correction can still be resent
 * after its station card disappears. Jobs without a kitchen link keep their own alert.
 */
export async function kitchenJobsNotWaiting(
  tx: Transaction,
  jobs: readonly { id: string; printerId: string; sourceId: string }[],
): Promise<Set<string>> {
  const settled = new Set<string>();
  if (jobs.length === 0) return settled;
  const links = await tx
    .select({
      printJobId: kitchenPrintJobs.printJobId,
      workingOrderId: kitchenPrintJobs.workingOrderId,
      stationId: kitchenPrintJobs.stationId,
      correctionSlip: kitchenPrintJobs.correctionSlip,
      queued: sql<number>`${kitchenPrintJobs}.rowid`,
    })
    .from(kitchenPrintJobs)
    .where(
      inIds(
        kitchenPrintJobs.printJobId,
        jobs.map((job) => job.sourceId),
      ),
    );
  if (links.length === 0) return settled;
  const orderIds = links.map((row) => row.workingOrderId);
  const reprints = await tx
    .select({
      workingOrderId: kitchenPrintJobs.workingOrderId,
      stationId: kitchenPrintJobs.stationId,
      printerId: printJobs.printerId,
      queued: sql<number>`${kitchenPrintJobs}.rowid`,
    })
    .from(kitchenPrintJobs)
    .innerJoin(printJobs, eq(printJobs.id, kitchenPrintJobs.printJobId))
    .where(
      and(
        inIds(kitchenPrintJobs.workingOrderId, orderIds),
        eq(kitchenPrintJobs.reprint, true),
        printedOrResent(printJobs),
      ),
    );
  const lastReprinted = new Map<string, number>();
  for (const row of reprints) {
    const key = `${row.workingOrderId}|${row.stationId}|${row.printerId}`;
    lastReprinted.set(key, Math.max(lastReprinted.get(key) ?? 0, row.queued));
  }
  const linksBySource = new Map<string, typeof links>();
  for (const row of links) {
    const own = linksBySource.get(row.printJobId);
    if (own === undefined) linksBySource.set(row.printJobId, [row]);
    else own.push(row);
  }
  const uncleared = new Map<string, typeof links>();
  for (const job of jobs) {
    const own = linksBySource.get(job.sourceId);
    if (own === undefined) continue;
    uncleared.set(
      job.id,
      own.filter(
        (row) =>
          (lastReprinted.get(`${row.workingOrderId}|${row.stationId}|${job.printerId}`) ?? 0) <=
          row.queued,
      ),
    );
  }
  const waitingLinks = [...uncleared.values()].flat().filter((row) => !row.correctionSlip);
  const paper = await readTicketPaper(tx, waitingLinks);
  const waitingOrders = [...new Set(waitingLinks.map((row) => row.workingOrderId))];
  const targets =
    waitingOrders.length === 0
      ? new Map<string, Set<string>>()
      : await readReprintTargets(tx, waitingOrders);
  for (const job of jobs) {
    const rows = uncleared.get(job.id);
    if (rows === undefined) continue;
    const waiting = rows.some(
      (row) =>
        row.correctionSlip ||
        (!paper?.printed({ ...row, printerId: job.printerId }) &&
          targets.get(row.workingOrderId)!.has(`${job.printerId}|${row.stationId}`)),
    );
    if (!waiting) settled.add(job.id);
  }
  return settled;
}
/**
 * The printing problems on a seated party's bills, the bills of every party merged into it
 * included. A party that does not exist is `party.not_open`, as on the other party reads.
 */
export async function listPrintProblems(tx: Transaction, partyId: string, now: Date = new Date()) {
  const [party] = await tx.select({ id: parties.id }).from(parties).where(eq(parties.id, partyId));
  if (party === undefined) throw new AppError("party.not_open", { partyId });
  const family = await partyFamily(tx, partyId);
  return readPrintProblems(tx, inArray(workingOrders.partyId, family), now, {
    includeWaiting: true,
  });
}
/** Which of `orderIds` have a printing problem at `stationId`. */
export async function ordersWithPrintProblem(
  tx: Transaction,
  stationId: string,
  orderIds: readonly string[],
  now: Date,
): Promise<Set<string>> {
  return (await stationOrdersWithPrintProblem(tx, [stationId], orderIds, now)).get(stationId)!;
}
/**
 * For each of `stationIds`, which of `orderIds` have a printing problem there, less a failed
 * ticket whose dishes a printer serving fewer stations printed there, such as the pass's when the
 * station's own printer printed.
 */
export async function stationOrdersWithPrintProblem(
  tx: Transaction,
  stationIds: readonly string[],
  orderIds: readonly string[],
  now: Date,
): Promise<Map<string, Set<string>>> {
  const found = new Map(stationIds.map((id) => [id, new Set<string>()]));
  if (stationIds.length === 0 || orderIds.length === 0) return found;
  const { printProblems } = await readPrintProblems(
    tx,
    and(
      inArray(kitchenPrintJobs.stationId, [...stationIds]),
      inArray(kitchenPrintJobs.workingOrderId, [...orderIds]),
    )!,
    now,
    { stationCard: true },
  );
  for (const problem of printProblems) found.get(problem.stationId)!.add(problem.workingOrderId);
  return found;
}
