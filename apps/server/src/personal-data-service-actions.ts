import { setImmediate as turn } from "node:timers/promises";
import {
  billReopenings,
  copiedBillAnswers,
  deferredClosures,
  unpaidDepartures,
  lineServiceCancellations,
  orderAmendments,
  orderEvents,
  orderGroups,
  parties,
  ticketItemMoves,
  workingOrderLines,
  workingOrders,
  type Database,
} from "@waitron/db";
import { jsonFile, type PersonalDataPart } from "@waitron/module";
import { and, eq, or, sql, type SQL } from "drizzle-orm";
import { alias, type SQLiteTable } from "drizzle-orm/sqlite-core";

const FILE = "service-actions.json";
const PAGE_SIZE = 100;

export async function readHistory<T>(
  db: Database,
  table: SQLiteTable,
  select: (range: SQL) => T[],
): Promise<T[]> {
  const end = db.get<{ last: number | null }>(sql`select max(rowid) as last from ${table}`)!.last;
  const result: T[] = [];
  let after = 0;
  // Pick the boundary before applying the person filter so a sparse history also yields.
  while (end !== null && after < end) {
    const boundary = db.get<{ last: number | null }>(sql`
      select max(rowid) as last from (
        select rowid from ${table} where rowid > ${after} and rowid <= ${end}
        order by rowid limit ${PAGE_SIZE}
      )`)!.last;
    if (boundary === null) break;
    for (const row of select(sql`${table}.rowid > ${after} and ${table}.rowid <= ${boundary}`)) {
      result.push(row);
    }
    after = boundary;
    if (after < end) await turn();
  }
  return result;
}

const fromOrder = alias(workingOrders, "from_order");
const toOrder = alias(workingOrders, "to_order");

export function byTime<T extends { id: string; at: string | null }>(a: T, b: T): number {
  return (a.at ?? "").localeCompare(b.at ?? "") || a.id.localeCompare(b.id);
}

function actionTimes(
  personId: string,
  actions: readonly (readonly [action: string, actor: string | null, at: string | null])[],
) {
  return actions.flatMap(([action, actor, at]) => (actor === personId ? [{ action, at }] : []));
}

async function serviceActions(db: Database, personId: string) {
  const events = await readHistory(db, orderEvents, (range) =>
    db
      .select({
        id: orderEvents.id,
        kind: orderEvents.kind,
        at: orderEvents.at,
        partyId: orderEvents.partyId,
        groupId: orderEvents.groupId,
        draftId: orderEvents.draftId,
        lineId: orderEvents.lineId,
        fromOrderId: orderEvents.fromOrderId,
        toOrderId: orderEvents.toOrderId,
        fromOrderNumber: fromOrder.orderNumber,
        toOrderNumber: toOrder.orderNumber,
        actor: orderEvents.actorId,
        from: orderEvents.fromPerson,
        to: orderEvents.toPerson,
      })
      .from(orderEvents)
      .leftJoin(fromOrder, eq(fromOrder.id, orderEvents.fromOrderId))
      .leftJoin(toOrder, eq(toOrder.id, orderEvents.toOrderId))
      .where(
        and(
          range,
          or(
            eq(orderEvents.actorId, personId),
            eq(orderEvents.fromPerson, personId),
            eq(orderEvents.toPerson, personId),
          ),
        ),
      )
      .all(),
  );
  const groups = await readHistory(db, orderGroups, (range) =>
    db
      .select({
        id: orderGroups.id,
        submittedBy: orderGroups.submittedBy,
        createdAt: orderGroups.createdAt,
        firedBy: orderGroups.firedBy,
        firedAt: orderGroups.firedAt,
      })
      .from(orderGroups)
      .where(
        and(range, or(eq(orderGroups.submittedBy, personId), eq(orderGroups.firedBy, personId))),
      )
      .all(),
  );
  const partyRows = await readHistory(db, parties, (range) =>
    db
      .select({
        id: parties.id,
        openedBy: parties.openedBy,
        openedAt: parties.openedAt,
        closedBy: parties.closedBy,
        closedAtDayClose: parties.closedAtDayClose,
        closedAt: parties.closedAt,
        allergyAnsweredBy: parties.allergyAnsweredBy,
        allergyAnsweredAt: parties.allergyAnsweredAt,
      })
      .from(parties)
      .where(
        and(
          range,
          or(
            eq(parties.openedBy, personId),
            eq(parties.closedBy, personId),
            eq(parties.allergyAnsweredBy, personId),
          ),
        ),
      )
      .all(),
  );
  const dishMoves = await readHistory(db, ticketItemMoves, (range) =>
    db
      .select({
        id: ticketItemMoves.id,
        lineId: ticketItemMoves.workingOrderLineId,
        order: workingOrders.orderNumber,
        fromStationId: ticketItemMoves.fromStationId,
        toStationId: ticketItemMoves.toStationId,
        at: ticketItemMoves.movedAt,
      })
      .from(ticketItemMoves)
      .leftJoin(workingOrderLines, eq(workingOrderLines.id, ticketItemMoves.workingOrderLineId))
      .leftJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(and(range, eq(ticketItemMoves.movedByPersonId, personId)))
      .all(),
  );
  const amendments = await readHistory(db, orderAmendments, (range) =>
    db
      .select({
        id: orderAmendments.id,
        order: workingOrders.orderNumber,
        kind: orderAmendments.kind,
        at: orderAmendments.eventAt,
      })
      .from(orderAmendments)
      .innerJoin(workingOrders, eq(workingOrders.id, orderAmendments.workingOrderId))
      .where(and(range, eq(orderAmendments.actorId, personId)))
      .all(),
  );
  const cancellations = await readHistory(db, lineServiceCancellations, (range) =>
    db
      .select({
        id: lineServiceCancellations.lineId,
        order: workingOrders.orderNumber,
        at: lineServiceCancellations.cancelledAt,
      })
      .from(lineServiceCancellations)
      .leftJoin(workingOrderLines, eq(workingOrderLines.id, lineServiceCancellations.lineId))
      .leftJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(and(range, eq(lineServiceCancellations.actorId, personId)))
      .all(),
  );
  const counterOrders = await readHistory(db, workingOrders, (range) =>
    db
      .select({
        id: workingOrders.id,
        order: workingOrders.orderNumber,
        answeredBy: workingOrders.allergyAnsweredBy,
        answeredAt: workingOrders.allergyAnsweredAt,
        parkedBy: workingOrders.parkedBy,
        parkedAt: workingOrders.parkedAt,
      })
      .from(workingOrders)
      .where(
        and(
          range,
          or(eq(workingOrders.allergyAnsweredBy, personId), eq(workingOrders.parkedBy, personId)),
        ),
      )
      .all(),
  );
  const lateConfirmations = await readHistory(db, workingOrderLines, (range) =>
    db
      .select({
        id: workingOrderLines.id,
        order: workingOrders.orderNumber,
        at: workingOrderLines.sentAt,
      })
      .from(workingOrderLines)
      .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(and(range, eq(workingOrderLines.lateConfirmedBy, personId)))
      .all(),
  );

  const reopenings = await readHistory(db, billReopenings, (range) =>
    db
      .select({
        id: billReopenings.id,
        order: workingOrders.orderNumber,
        reopenedBy: billReopenings.reopenedBy,
        authorizedBy: billReopenings.authorizedBy,
        reopenedAt: billReopenings.reopenedAt,
        closedBy: billReopenings.closedBy,
        closedAt: billReopenings.closedAt,
      })
      .from(billReopenings)
      .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
      .where(
        and(
          range,
          or(
            eq(billReopenings.reopenedBy, personId),
            eq(billReopenings.authorizedBy, personId),
            eq(billReopenings.closedBy, personId),
          ),
        ),
      )
      .all(),
  );
  const departures = await readHistory(db, unpaidDepartures, (range) =>
    db
      .select({
        id: unpaidDepartures.id,
        order: workingOrders.orderNumber,
        recordedBy: unpaidDepartures.recordedBy,
        authorizedBy: unpaidDepartures.authorizedBy,
        at: unpaidDepartures.recordedAt,
      })
      .from(unpaidDepartures)
      .innerJoin(workingOrders, eq(workingOrders.id, unpaidDepartures.workingOrderId))
      .where(
        and(
          range,
          or(
            eq(unpaidDepartures.recordedBy, personId),
            eq(unpaidDepartures.authorizedBy, personId),
          ),
        ),
      )
      .all(),
  );
  const closures = await readHistory(db, deferredClosures, (range) =>
    db
      .select({
        id: deferredClosures.id,
        order: workingOrders.orderNumber,
        at: deferredClosures.closedAt,
      })
      .from(deferredClosures)
      .innerJoin(workingOrders, eq(workingOrders.id, deferredClosures.workingOrderId))
      .where(and(range, eq(deferredClosures.actorId, personId)))
      .all(),
  );
  const answers = await readHistory(db, copiedBillAnswers, (range) =>
    db
      .select({
        id: copiedBillAnswers.id,
        order: workingOrders.orderNumber,
        at: copiedBillAnswers.answeredAt,
      })
      .from(copiedBillAnswers)
      .innerJoin(workingOrders, eq(workingOrders.id, copiedBillAnswers.workingOrderId))
      .where(and(range, eq(copiedBillAnswers.personId, personId)))
      .all(),
  );

  return {
    billReopenings: reopenings
      .flatMap((row) =>
        actionTimes(personId, [
          ["reopened", row.reopenedBy, row.reopenedAt],
          ["authorized", row.authorizedBy, row.reopenedAt],
          ["closed", row.closedBy, row.closedAt],
        ]).map((action) => ({ id: row.id, order: row.order, ...action })),
      )
      .sort(byTime)
      .map(({ order, action, at }) => ({ order, action, at })),
    walkOuts: departures
      .flatMap((row) =>
        actionTimes(personId, [
          ["recorded", row.recordedBy, row.at],
          ["authorized", row.authorizedBy, row.at],
        ]).map((action) => ({ id: row.id, order: row.order, ...action })),
      )
      .sort(byTime)
      .map(({ order, action, at }) => ({ order, action, at })),
    payLaterClosures: closures
      .sort(byTime)
      .map(({ order, at }) => ({ order, action: "closed", at })),
    copiedBillAnswers: answers
      .sort(byTime)
      .map(({ order, at }) => ({ order, action: "answered", at })),
    orderEvents: events.sort(byTime).map((event) => ({
      kind: event.kind,
      at: event.at,
      partyId: event.partyId,
      groupId: event.groupId,
      draftId: event.draftId,
      lineId: event.lineId,
      fromOrderId: event.fromOrderId,
      toOrderId: event.toOrderId,
      fromOrderNumber: event.fromOrderNumber,
      toOrderNumber: event.toOrderNumber,
      yourPart: actionTimes(personId, [
        ["actor", event.actor, event.at],
        ["from", event.from, event.at],
        ["to", event.to, event.at],
      ]).map(({ action }) => action),
    })),
    groups: groups
      .flatMap((row) =>
        actionTimes(personId, [
          ["submitted", row.submittedBy, row.createdAt],
          ["fired", row.firedBy, row.firedAt],
        ]).map((action) => ({ id: row.id, ...action })),
      )
      .sort(byTime)
      .map(({ id, ...action }) => ({ groupId: id, ...action })),
    parties: partyRows
      .flatMap((row) =>
        actionTimes(personId, [
          ["opened", row.openedBy, row.openedAt],
          ["closed", row.closedAtDayClose ? null : row.closedBy, row.closedAt],
          ["answeredAllergyQuestion", row.allergyAnsweredBy, row.allergyAnsweredAt],
        ]).map((action) => ({ id: row.id, ...action })),
      )
      .sort(byTime)
      .map(({ id, ...action }) => ({ partyId: id, ...action })),
    dishMoves: dishMoves.sort(byTime).map(({ lineId, order, fromStationId, toStationId, at }) => ({
      lineId,
      order,
      fromStationId,
      toStationId,
      at,
    })),
    amendments: amendments.sort(byTime).map(({ order, kind, at }) => ({ order, kind, at })),
    cancellations: cancellations.sort(byTime).map(({ id, ...row }) => ({ lineId: id, ...row })),
    parkedOrders: counterOrders
      .filter((r) => r.parkedBy === personId)
      .map((r) => ({ id: r.id, order: r.order, at: r.parkedAt }))
      .sort(byTime)
      .map(({ order, at }) => ({ order, at })),
    counterAllergyAnswers: counterOrders
      .filter((r) => r.answeredBy === personId)
      .map((r) => ({ id: r.id, order: r.order, at: r.answeredAt }))
      .sort(byTime)
      .map(({ order, at }) => ({ order, at })),
    lateConfirmations: lateConfirmations.sort(byTime).map(({ id, order, at }) => ({
      lineId: id,
      order,
      sentAt: at,
    })),
  };
}

export function serviceActionsPersonalData(db: Database): PersonalDataPart[] {
  return [
    {
      owner: "server",
      part: {
        files: [FILE],
        // Scan after the initial write turn so other requests can write between pages.
        prepare:
          async (_tx, { personId }) =>
          async () => {
            const data = await serviceActions(db, personId);
            return Object.values(data).some((entries) => entries.length > 0)
              ? [jsonFile(FILE, data)]
              : [];
          },
      },
    },
  ];
}
