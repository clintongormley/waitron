import { and, asc, desc, eq, gt, gte, inArray, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  devices,
  drawerEntries,
  isReceiptPrinter,
  persons,
  printers,
  type Transaction,
} from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  rawCentsToDecimal,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";

const recount = alias(drawerEntries, "recount");
const linked = alias(drawerEntries, "linked");
const finish = alias(drawerEntries, "finish");
const firstPerson = alias(persons, "first_person");
const recountPerson = alias(persons, "recount_person");
const finishPerson = alias(persons, "finish_person");
const reportDate = sql<string>`coalesce(${finish.recordedAt}, ${drawerEntries.recordedAt})`;

type Entry = typeof drawerEntries.$inferSelect;
type Filter = { startAt: string; endAt: string } | { finishId: string };

function count(row: Entry, person: string) {
  const counted = centsToDecimal(row.amount);
  const expected = row.facts!.expected as Decimal;
  return {
    person,
    at: row.recordedAt,
    expected,
    counted,
    difference: subtractDecimal(counted, expected),
    cashMoved: row.facts!.cashMovedWhileCounting === true,
  };
}

function countIds(
  tx: Transaction,
  nodeIds: readonly string[],
  filter: Extract<Filter, { startAt: string }>,
) {
  const finishes = tx
    .select({ id: finish.firstCountId })
    .from(finish)
    .where(
      and(
        eq(finish.kind, "finish"),
        inArray(finish.nodeId, nodeIds),
        gte(finish.recordedAt, filter.startAt),
        lt(finish.recordedAt, filter.endAt),
      ),
    );

  const last = tx
    .select({ sequence: finish.sequence })
    .from(finish)
    .where(
      and(
        eq(finish.printerId, printers.id),
        eq(finish.kind, "finish"),
        inArray(finish.nodeId, nodeIds),
      ),
    )
    .orderBy(desc(finish.sequence))
    .limit(1);
  const pending = tx
    .select({ id: drawerEntries.id })
    .from(printers)
    .crossJoin(drawerEntries)
    .where(
      and(
        eq(drawerEntries.printerId, printers.id),
        gt(drawerEntries.sequence, sql`coalesce((${last}), 0)`),
        eq(drawerEntries.kind, "count"),
      ),
    );
  return finishes.unionAll(pending);
}

async function readRows(tx: Transaction, nodeIds: readonly string[], filter: Filter) {
  // Without an explicit index SQLite looks through the drawer's whole history for each count.
  const related = (kind: "recount" | "finish") => sql`(
    select ${linked.id} from ${drawerEntries} as ${linked} indexed by drawer_entries_first_count_idx
    where ${linked.firstCountId} = ${drawerEntries.id}
      and ${linked.printerId} = ${drawerEntries.printerId}
      and ${linked.kind} = ${kind}
      and ${inArray(linked.nodeId, nodeIds)}
    order by ${linked.sequence} desc limit 1
  )`;
  // The direct link lets SQLite look up the count by ID when printing a single close.
  const selection =
    "finishId" in filter
      ? and(eq(finish.id, filter.finishId), eq(drawerEntries.id, finish.firstCountId))
      : inArray(drawerEntries.id, countIds(tx, nodeIds, filter));
  return tx
    .select({
      first: drawerEntries,
      firstName: firstPerson.displayName,
      recount,
      recountName: recountPerson.displayName,
      finish,
      finishName: finishPerson.displayName,
      drawerName: printers.name,
      deleted: sql<boolean>`${printers.deletedAt} is not null`.mapWith(Boolean),
      assigned: sql<boolean>`exists (
        select 1 from ${devices}
        where ${devices.cashDrawerPrinterId} = ${printers.id} and ${devices.active} = 1
      )`.mapWith(Boolean),
    })
    .from(drawerEntries)
    .innerJoin(printers, and(eq(printers.id, drawerEntries.printerId), isReceiptPrinter()))
    .innerJoin(firstPerson, eq(firstPerson.id, drawerEntries.personId))
    .leftJoin(recount, eq(recount.id, related("recount")))
    .leftJoin(recountPerson, eq(recountPerson.id, recount.personId))
    .leftJoin(finish, eq(finish.id, related("finish")))
    .leftJoin(finishPerson, eq(finishPerson.id, finish.personId))
    .where(and(eq(drawerEntries.kind, "count"), inArray(drawerEntries.nodeId, nodeIds), selection))
    .orderBy(desc(reportDate), desc(drawerEntries.sequence), asc(drawerEntries.id));
}

function history(row: Awaited<ReturnType<typeof readRows>>[number]) {
  const first = count(row.first, row.firstName);
  const recounted = row.recount === null ? null : count(row.recount, row.recountName!);
  const finished = row.finish;
  const bankWithdrawal = finished === null ? null : centsToDecimal(finished.amount);
  const amountLeft = finished?.facts?.amountLeft as Decimal | undefined;
  return {
    id: row.first.id,
    drawerId: row.first.printerId,
    drawerName: row.drawerName,
    assigned: row.assigned,
    deleted: row.deleted,
    first,
    recount: recounted,
    finished:
      finished === null
        ? null
        : {
            id: finished.id,
            person: row.finishName!,
            at: finished.recordedAt,
            bankWithdrawal: bankWithdrawal!,
            amountLeft: amountLeft!,
            difference: finished.facts!.difference as Decimal,
            cashAfterCount: subtractDecimal(
              addDecimal(bankWithdrawal!, amountLeft!),
              (recounted ?? first).counted,
            ),
          },
  };
}

export async function listDrawerCloses(
  tx: Transaction,
  nodeIds: readonly string[],
  selection: Extract<Filter, { startAt: string }>,
) {
  return (await readRows(tx, nodeIds, selection)).map(history);
}

export async function readDrawerCloseForPrint(
  tx: Transaction,
  nodeIds: readonly string[],
  finishId: string,
) {
  const [row] = await readRows(tx, nodeIds, { finishId });
  if (row === undefined) return null;

  // The saved count read every box's entries on this drawer, so the slip must too.
  const onDrawer = eq(drawerEntries.printerId, row.first.printerId);
  const [previous] = await tx
    .select({
      at: drawerEntries.recordedAt,
      sequence: drawerEntries.sequence,
      facts: drawerEntries.facts,
    })
    .from(drawerEntries)
    .where(
      and(
        onDrawer,
        eq(drawerEntries.kind, "finish"),
        lt(drawerEntries.sequence, row.first.sequence),
      ),
    )
    .orderBy(desc(drawerEntries.sequence))
    .limit(1);

  // Cash after the final count is not in its expected figure.
  const finalCount = row.recount ?? row.first;
  const inTotal = or(
    eq(drawerEntries.kind, "card_payment"),
    lt(drawerEntries.sequence, finalCount.sequence),
  );
  const amounts = await tx
    .select({
      kind: drawerEntries.kind,
      amount: sql<string>`cast(sum(case when ${inTotal} then ${drawerEntries.amount} else 0 end) as text)`,
      firstAt: sql<string>`min(${drawerEntries.recordedAt})`,
    })
    .from(drawerEntries)
    .where(
      and(
        onDrawer,
        gt(drawerEntries.sequence, previous?.sequence ?? 0),
        lt(drawerEntries.sequence, row.finish!.sequence),
        inArray(drawerEntries.kind, [
          "cash_payment",
          "cash_refund",
          "cash_in",
          "cash_out",
          "card_payment",
        ]),
      ),
    )
    .groupBy(drawerEntries.kind);
  const total = (kind: Entry["kind"]) =>
    rawCentsToDecimal(amounts.find((movement) => movement.kind === kind)?.amount ?? "0");
  const close = history(row);
  return {
    drawerName: close.drawerName,
    from:
      previous?.at ??
      [row.first.recordedAt, ...amounts.map((movement) => movement.firstAt)].sort()[0]!,
    finished: close.finished!,
    count: close.recount ?? close.first,
    openingCash: (previous?.facts?.amountLeft as Decimal | undefined) ?? centsToDecimal(0),
    cashSales: total("cash_payment"),
    cashRefunds: total("cash_refund"),
    cashIn: total("cash_in"),
    cashOut: total("cash_out"),
    cardPayments: total("card_payment"),
  };
}

export type DrawerCloseForPrint = NonNullable<Awaited<ReturnType<typeof readDrawerCloseForPrint>>>;
