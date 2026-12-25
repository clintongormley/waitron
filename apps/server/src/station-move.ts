import { captureKitchenActivity } from "./attendance-capture.js";
import type { OrderAttendance } from "./working-order-context.js";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import {
  insertInChunks,
  kitchenStations,
  ticketItemMoves,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { parseBillEditExpected, requireOrderBillEditor } from "./bill-editing.js";
import { invalid } from "./bill-allocation.js";
import type { BillEditExpected } from "./order-drafts.js";
import { raiseReleasedAtClosedStation } from "./closed-station-alert.js";
import { hasUngroupedHoldPaper } from "./kitchen-ticket-paper.js";
import { enqueueStationMoved } from "./kitchen-ticket-corrections.js";
import { firedQuantity } from "./kitchen-ticket-state.js";
import { enqueueKitchenTickets } from "./kitchen-ticket-enqueue.js";
import type { CorrectionItem } from "./kitchen-ticket-corrections.js";
import type { TicketState } from "./kitchen-ticket-state.js";
import type { FiredItem } from "./kitchen-ticket-items.js";
import { notifyKitchenAllergyDestination } from "./kitchen-allergy.js";
import { VENUE_SERVICE } from "./modules.js";
import { heldItem, requestedItem } from "./kitchen-phase.js";
import { passWaitingStations } from "./kitchen-release.js";
import {
  heldPaperStations,
  holdPaperFor,
  printedHeldGroups,
  recordHeldPaper,
} from "./order-group-hold-paper.js";
import { readLineCancellations } from "./line-service-state.js";
import { runServiceCommand } from "./parties.js";
import type { CustomerRequestConfig, OriginConfig, TradingContext } from "./trading-context.js";
import { bumpRevisionKeepingPayment } from "./working-order-edit-state.js";
import { lastOrderLineColumns, makersByLine } from "./working-order-kitchen-fire.js";
import { readOrderRevision } from "./working-order-context.js";
import type { RoutingOnce } from "./working-order-kitchen-fire.js";
import "./errors.js";

export type Rerouted = ReadonlyMap<string, { stationId: string; stationName: string }>;

export function unchosenAtClosedStation(
  row: {
    stationChosenAt: string | null;
    stationRetainedAtRelease: boolean;
    makeAtStationId: string | null;
    stationId: string;
  },
  state: { active: boolean; open: boolean } | undefined,
): boolean {
  return (
    !state ||
    (!row.stationRetainedAtRelease &&
      (!state.active || (row.stationChosenAt === null && row.makeAtStationId !== row.stationId)))
  );
}

/** Rerouting a paid bill changes the ticket, not the line's make-at choice. */
export async function rerouteHeldAtRelease(
  tx: Transaction,
  cfg: OriginConfig | CustomerRequestConfig,
  orderId: string,
  scope: SQL,
  routing: RoutingOnce,
): Promise<Rerouted> {
  const held = await tx
    .select({
      id: ticketItems.id,
      lineId: ticketItems.workingOrderLineId,
      lineNo: workingOrderLines.lineNo,
      stationId: ticketItems.stationId,
      stationChosenAt: ticketItems.stationChosenAt,
      stationRetainedAtRelease: ticketItems.stationRetainedAtRelease,
      parentLineId: workingOrderLines.parentLineId,
      productId: workingOrderLines.productId,
      latePeriodId: workingOrderLines.latePeriodId,
      ...lastOrderLineColumns,
      makeAtStationId: workingOrderLines.makeAtStationId,
      groupId: workingOrderLines.groupId,
      quantity: firedQuantity,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, orderId),
        scope,
        heldItem(),
        eq(ticketItems.state, "queued"),
        eq(ticketItems.madeHere, false),
      ),
    );
  if (held.length === 0) return new Map();
  const opened = routing.opened();
  const states =
    opened === undefined
      ? await VENUE_SERVICE.stationStates(tx, routing.at)
      : await (await opened).stations();
  const closed = held.filter((row) => {
    const state = states.get(row.stationId);
    return !state || !state.active || !state.open;
  });
  const unchosen = closed.filter((row) => unchosenAtClosedStation(row, states.get(row.stationId)));
  const dishes = unchosen.filter((row) => row.parentLineId === null && row.productId !== null);
  const stranded = unchosen.filter((row) => row.parentLineId !== null || row.productId === null);
  const alertStranded = async () => {
    if (stranded.length === 0) return;
    const waiting = await passWaitingStations(
      tx,
      stranded.map((row) => row.stationId),
    );
    const byStation = new Map<
      string,
      { stationId: string; stationName: string; lineIds: string[] }
    >();
    for (const row of [...stranded].sort((a, b) => a.lineNo - b.lineNo)) {
      const station = byStation.get(row.stationId) ?? {
        stationId: row.stationId,
        stationName: states.get(row.stationId)?.name ?? row.stationId,
        lineIds: [],
      };
      station.lineIds.push(row.lineId);
      byStation.set(row.stationId, station);
    }
    const stations = [...byStation.values()];
    await raiseReleasedAtClosedStation(
      tx,
      cfg,
      orderId,
      routing.at,
      stations.filter((station) => !waiting.has(station.stationId)),
      stations.filter((station) => waiting.has(station.stationId)),
    );
  };
  if (dishes.length === 0) {
    await alertStranded();
    return new Map();
  }
  const resolver = await routing();
  const zoneId = (await VENUE_SERVICE.findOrderContext(tx, orderId))?.zoneId ?? null;
  const routes = await makersByLine(
    resolver,
    zoneId,
    dishes.map((dish) => ({ ...dish, id: dish.lineId })),
  );
  const moving = dishes.flatMap((row) => {
    const outcome = routes.get(row.lineId);
    if (
      outcome?.kind !== "made" ||
      outcome.route.kind !== "station" ||
      outcome.route.stationId === row.stationId
    ) {
      stranded.push(row);
      return [];
    }
    return [{ ...row, toStationId: outcome.route.stationId }];
  });
  const printed = await printedHeldGroups(
    tx,
    moving.flatMap((row) => (row.groupId === null ? [] : [row.groupId])),
  );
  const byDestination = new Map<string, typeof moving>();
  for (const row of moving)
    byDestination.set(row.toStationId, [...(byDestination.get(row.toStationId) ?? []), row]);
  const rerouted = new Map<string, { stationId: string; stationName: string }>();
  for (const [destinationId, rows] of byDestination) {
    const destination = states.get(destinationId);
    if (!destination) throw new Error("re-route destination is absent from the venue snapshot");
    const corrections: CorrectionItem[] = rows.flatMap((row) => {
      const group = row.groupId === null ? undefined : printed.get(row.groupId);
      return group === undefined
        ? []
        : [
            {
              workingOrderLineId: row.lineId,
              stationId: row.stationId,
              quantity: row.quantity,
              wasStarted: false,
              group,
              holdGroupId: row.groupId!,
            },
          ];
    });
    await enqueueStationMoved(tx, cfg, orderId, corrections, destination.name);
    for (const row of rows) {
      const old = states.get(row.stationId);
      if (!old) throw new Error("held ticket has no old station in this venue");
      await tx
        .update(ticketItems)
        .set({
          stationId: destinationId,
          queuedAt: routing.at.toISOString(),
          holdPaperQueued: false,
        })
        .where(eq(ticketItems.id, row.id));
      rerouted.set(row.lineId, { stationId: row.stationId, stationName: old.name });
    }
  }
  await alertStranded();
  return rerouted;
}

/**
 * Whether unfired work on HOLD paper arriving at a station gets its group's HOLD paper there, by group then
 * station: true when the station is already recorded for the group, false when it is not but gets
 * the paper now, absent when it gets nothing until the fire. A station not recorded gets the paper
 * only when the group has HOLD paper somewhere, the station prints held work now, and it holds no
 * other unfired, uncancelled work of the group besides `arrivingLineIds`.
 */
export async function heldPaperReach(
  tx: Transaction,
  arrivals: readonly { groupId: string; stationId: string }[],
  arrivingLineIds: readonly string[],
): Promise<Map<string, Map<string, boolean>>> {
  const reach = new Map<string, Map<string, boolean>>();
  const set = (groupId: string, stationId: string, recorded: boolean) =>
    reach.set(groupId, (reach.get(groupId) ?? new Map<string, boolean>()).set(stationId, recorded));
  if (arrivals.length === 0) return reach;
  const recorded = await heldPaperStations(
    tx,
    arrivals.map((arrival) => arrival.groupId),
  );
  const printing = new Set(
    (
      await tx
        .select({ id: kitchenStations.id, printHeldWork: kitchenStations.printHeldWork })
        .from(kitchenStations)
        .where(
          inArray(kitchenStations.id, [...new Set(arrivals.map((arrival) => arrival.stationId))]),
        )
    )
      .filter((station) => station.printHeldWork)
      .map((station) => station.id),
  );
  const candidates: { groupId: string; stationId: string }[] = [];
  for (const arrival of arrivals) {
    const stations = recorded.get(arrival.groupId);
    if (stations === undefined) continue;
    if (stations.has(arrival.stationId)) set(arrival.groupId, arrival.stationId, true);
    else if (printing.has(arrival.stationId)) candidates.push(arrival);
  }
  if (candidates.length === 0) return reach;
  const others = await tx
    .select({
      groupId: workingOrderLines.groupId,
      stationId: ticketItems.stationId,
      lineId: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(
      and(
        inArray(workingOrderLines.groupId, [...new Set(candidates.map((c) => c.groupId))]),
        inArray(ticketItems.stationId, [...new Set(candidates.map((c) => c.stationId))]),
        isNull(ticketItems.firedAt),
        notInArray(workingOrderLines.id, [...arrivingLineIds]),
      ),
    );
  const cancelled = await readLineCancellations(
    tx,
    others.map((row) => row.lineId),
  );
  const holding = new Set(
    others
      .filter((row) => (cancelled.get(row.lineId) ?? 0) < row.quantity)
      .map((row) => `${row.groupId}|${row.stationId}`),
  );
  for (const { groupId, stationId } of candidates)
    if (!holding.has(`${groupId}|${stationId}`)) set(groupId, stationId, false);
  return reach;
}

/** {@link heldPaperReach} for moved dishes arriving at one station, by group. */
async function destinationHoldPaper(
  tx: Transaction,
  stationId: string,
  groupIds: readonly string[],
  arrivingLineIds: readonly string[],
): Promise<Map<string, boolean>> {
  const reach = await heldPaperReach(
    tx,
    groupIds.map((groupId) => ({ groupId, stationId })),
    arrivingLineIds,
  );
  return new Map([...reach].map(([groupId, stations]) => [groupId, stations.get(stationId)!]));
}

/** A held or fired record may move while queued, with no part served.
 * Made-here records are always fired and ready, and stay at their sending device's station. */
export function stillMovable(
  item: { state: TicketState; madeHere: boolean },
  line: { servedAt: string | null; servedQuantity: number },
): boolean {
  return (
    item.state === "queued" && !item.madeHere && line.servedAt === null && line.servedQuantity === 0
  );
}

export interface StationMoveRequest {
  submissionId: string;
  lineIds: readonly string[];
  stationId: string;
}

export interface StationMoveResult {
  revision: number;
  stationId: string;
  moved: { workingOrderLineId: string; fromStationId: string }[];
}

export interface StationMoveActor {
  deviceId: string | null;
  personId: string | null;
}

export type StationMover = StationMoveActor &
  ({ kind: "order"; expectedEdit: BillEditExpected | null } | { kind: "kitchen" });

export interface StationMoveOptions {
  attendance?: OrderAttendance;
  /** Closing a station relocates all waiting kitchen work, including split-off extras. */
  includeExtras?: boolean;
  /** Refuses the named dishes by the station they sit at, asked once per station; runs inside the
   *  command so a replay skips it. */
  assertFrom?: (stationId: string) => void | Promise<void>;
}

export async function moveDishesToStation(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  request: StationMoveRequest,
  mover: StationMover,
  options: StationMoveOptions = {},
): Promise<StationMoveResult> {
  if (mover.kind !== "order" && mover.kind !== "kitchen") throw invalid("authority");
  const at = new Date();
  const lineIds = [...new Set(request.lineIds)].sort();
  const expectedEdit =
    mover.kind === "order" && mover.expectedEdit != null
      ? parseBillEditExpected(mover.expectedEdit)
      : null;
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId: orderId },
    request.submissionId,
    "line.move_station",
    { orderId, lineIds, stationId: request.stationId, authority: mover.kind, expectedEdit },
    async () => {
      const [order] = await tx
        .select({ status: workingOrders.status, collectedAt: workingOrders.collectedAt })
        .from(workingOrders)
        .where(eq(workingOrders.id, orderId));
      if (order === undefined)
        throw new AppError("working_order.not_found", { workingOrderId: orderId });
      if (order.status === "abandoned")
        throw new AppError("working_order.not_open", { workingOrderId: orderId });
      if (order.collectedAt !== null)
        throw new AppError("working_order.already_collected", { workingOrderId: orderId });

      if (mover.kind === "order")
        await requireOrderBillEditor(tx, orderId, {
          operatorId: mover.personId ?? undefined,
          expectedEdit,
        });
      const stations = await VENUE_SERVICE.stationStates(tx, at);
      const destination = stations.get(request.stationId);
      if (destination === undefined)
        throw new AppError("station.not_found", { stationId: request.stationId });
      if (!destination.active)
        throw new AppError("route.station_inactive", { stationId: request.stationId });

      const rows =
        lineIds.length === 0
          ? []
          : await tx
              .select({
                id: workingOrderLines.id,
                workingOrderId: workingOrderLines.workingOrderId,
                parentLineId: workingOrderLines.parentLineId,
                servedAt: workingOrderLines.servedAt,
                servedQuantity: workingOrderLines.servedQuantity,
                groupId: workingOrderLines.groupId,
                ticketItemId: ticketItems.id,
                stationId: ticketItems.stationId,
                state: ticketItems.state,
                firedAt: ticketItems.firedAt,
                requestedAt: ticketItems.requestedAt,
                holdPaperQueued: ticketItems.holdPaperQueued,
                madeHere: ticketItems.madeHere,
                quantity: firedQuantity,
              })
              .from(workingOrderLines)
              .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
              .where(inArray(workingOrderLines.id, lineIds))
              .orderBy(workingOrderLines.lineNo);
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const lineId of lineIds) {
        const row = byId.get(lineId);
        if (row === undefined || row.workingOrderId !== orderId)
          throw new AppError("tab.line_not_found", { tabId: orderId, lineId });
        if (row.parentLineId !== null && !options.includeExtras)
          throw new AppError("ticket.extra_not_movable", { workingOrderId: orderId, lineId });
        if (row.ticketItemId === null)
          throw new AppError("ticket.not_sent", { workingOrderId: orderId, lineId });
        if (row.madeHere)
          throw new AppError("ticket.made_here", { ticketItemId: row.ticketItemId });
        if (!stillMovable({ state: row.state!, madeHere: false }, row)) {
          if (mover.kind === "kitchen")
            throw new AppError("ticket.already_started", { ticketItemId: row.ticketItemId });
          const stationId = row.stationId!;
          const stationName =
            stations.get(stationId)?.name ??
            (
              await tx
                .select({ name: kitchenStations.name })
                .from(kitchenStations)
                .where(eq(kitchenStations.id, stationId))
            )[0]!.name;
          throw new AppError("ticket.already_started", {
            ticketItemId: row.ticketItemId,
            stationName,
          });
        }
      }
      if (options.assertFrom) {
        const asked = new Set<string>();
        for (const row of rows) {
          const stationId = row.stationId!;
          if (asked.has(stationId)) continue;
          asked.add(stationId);
          await options.assertFrom(stationId);
        }
      }
      const moving = rows.filter((row) => row.stationId !== request.stationId);
      if (moving.length === 0)
        return {
          revision: await readOrderRevision(tx, orderId),
          stationId: request.stationId,
          moved: [],
        };
      const [destinationSettings] = await tx
        .select({
          waitsForPass: kitchenStations.waitsForPass,
          printHeldWork: kitchenStations.printHeldWork,
        })
        .from(kitchenStations)
        .where(eq(kitchenStations.id, request.stationId));
      const destinationWaits = destinationSettings!.waitsForPass;
      const startsHere = (row: (typeof moving)[number]) =>
        !destinationWaits && row.firedAt === null && row.requestedAt !== null;
      const holdPaper = await holdPaperFor(
        tx,
        moving.flatMap((row) =>
          row.groupId === null || row.firedAt !== null ? [] : [row.groupId],
        ),
      );
      const paperOf = (row: (typeof moving)[number]) =>
        row.groupId === null ? undefined : holdPaper(row.groupId, row);
      const counterOnPaper = (row: (typeof moving)[number]) =>
        row.groupId === null && hasUngroupedHoldPaper(row);
      // A fired group's Requested dish moving to a station that waits is corrected at any station
      // recorded for its group, so it joins the destination's HOLD paper whether or not the station
      // it leaves had any; one moving to a station that does not wait starts there and prints an
      // ordinary ticket instead.
      const arrivesOnPaper = (row: (typeof moving)[number]) =>
        !startsHere(row) &&
        (paperOf(row) !== undefined ||
          (row.groupId !== null && row.firedAt === null && row.requestedAt !== null));
      const byStation = new Map<string, typeof moving>();
      for (const row of moving)
        byStation.set(row.stationId!, [...(byStation.get(row.stationId!) ?? []), row]);
      for (const [oldStationId, lines] of byStation) {
        const corrections: CorrectionItem[] = lines.flatMap((row) => {
          const group = paperOf(row);
          if (row.firedAt === null && group === undefined && !counterOnPaper(row)) return [];
          return [
            {
              workingOrderLineId: row.id,
              stationId: oldStationId,
              quantity: row.quantity,
              wasStarted: false,
              ...(group === undefined
                ? counterOnPaper(row)
                  ? { ungroupedHold: true as const }
                  : {}
                : { group, holdGroupId: row.groupId! }),
            },
          ];
        });
        await enqueueStationMoved(tx, cfg, orderId, corrections, destination.name);
      }
      const changed = await tx
        .update(ticketItems)
        .set({
          stationId: request.stationId,
          queuedAt: at.toISOString(),
          stationChosenAt: at.toISOString(),
          stationRetainedAtRelease: false,
          holdPaperQueued: false,
        })
        .where(
          and(
            inArray(
              ticketItems.id,
              moving.map((row) => row.ticketItemId!),
            ),
            eq(ticketItems.state, "queued"),
          ),
        )
        .returning({ id: ticketItems.id });
      if (changed.length !== moving.length)
        throw new Error("station move changed an unexpected number of ticket items");
      const starting = moving.filter(startsHere);
      if (starting.length > 0) {
        const started = await tx
          .update(ticketItems)
          .set({ firedAt: at.toISOString(), passControlled: false })
          .where(
            and(
              inArray(
                ticketItems.id,
                starting.map((row) => row.ticketItemId!),
              ),
              requestedItem(),
            ),
          )
          .returning({ id: ticketItems.id });
        if (started.length !== starting.length)
          throw new Error("station move started an unexpected number of ticket items");
      }
      await insertInChunks(
        tx,
        ticketItemMoves,
        moving.map((row) => ({
          workingOrderLineId: row.id,
          fromStationId: row.stationId!,
          toStationId: request.stationId,
          movedAt: at.toISOString(),
          movedByDeviceId: mover.deviceId,
          movedByPersonId: mover.personId,
        })),
      );
      if (order.status === "open")
        await tx
          .update(workingOrderLines)
          .set({ makeAtStationId: request.stationId })
          .where(
            inArray(
              workingOrderLines.id,
              moving.map((row) => row.id),
            ),
          );
      const paperAtDestination = await destinationHoldPaper(
        tx,
        request.stationId,
        moving.flatMap((row) => (arrivesOnPaper(row) ? [row.groupId!] : [])),
        moving.map((row) => row.id),
      );
      for (const [oldStationId, lines] of byStation) {
        const from = stations.get(oldStationId)?.name;
        if (from === undefined) throw new Error("moving ticket has no old station in this venue");
        const fired: FiredItem[] = lines
          .filter((row) => row.firedAt !== null || startsHere(row))
          .map((row) => ({
            workingOrderLineId: row.id,
            stationId: request.stationId,
            quantity: row.quantity,
          }));
        if (fired.length > 0) await enqueueKitchenTickets(tx, cfg, orderId, fired, { from });
        if (destinationWaits && destinationSettings!.printHeldWork) {
          const held = lines.filter(counterOnPaper).map((row) => ({
            workingOrderLineId: row.id,
            stationId: request.stationId,
            quantity: row.quantity,
          }));
          await enqueueKitchenTickets(tx, cfg, orderId, held, { mark: "HOLD", from });
        }
        for (const [groupId, recorded] of paperAtDestination) {
          const held: FiredItem[] = lines
            .filter((row) => row.groupId === groupId && arrivesOnPaper(row))
            .map((row) => ({
              workingOrderLineId: row.id,
              stationId: request.stationId,
              quantity: row.quantity,
            }));
          if (held.length === 0) continue;
          const carried = await enqueueKitchenTickets(tx, cfg, orderId, held, {
            mark: "HOLD",
            from,
          });
          if (!recorded && carried.has(request.stationId))
            await recordHeldPaper(tx, groupId, new Set([request.stationId]));
        }
      }
      await notifyKitchenAllergyDestination(
        tx,
        cfg,
        changed.map((row) => row.id),
      );
      await bumpRevisionKeepingPayment(tx, [orderId]);
      await captureKitchenActivity(
        tx,
        options.attendance,
        mover.personId,
        [orderId],
        `bill:${orderId}:${request.submissionId}`,
      );
      return {
        revision: await readOrderRevision(tx, orderId),
        stationId: request.stationId,
        moved: moving.map((row) => ({ workingOrderLineId: row.id, fromStationId: row.stationId! })),
      };
    },
  );
}
