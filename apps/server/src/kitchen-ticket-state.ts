import {
  printJobs,
  stationPrinterPairs,
  ticketItemMoves,
  ticketState,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { sql, type SQL, gt, and, eq, inArray, ne, isNull, isNotNull, or } from "drizzle-orm";

/** `queued → preparing → ready`. */
export type TicketState = (typeof ticketState.enumValues)[number];
/** Whether the cook has started an item. */
export function isStarted(state: TicketState | null): boolean {
  return state === "preparing" || state === "ready";
}
export function waitingWithHoldPaper(): SQL {
  return and(
    isNull(ticketItems.firedAt),
    isNotNull(ticketItems.requestedAt),
    eq(ticketItems.holdPaperQueued, true),
  )!;
}

/**
 * What the kitchen was asked to make: the ticket item's fired quantity. A ticket item with none
 * reads its line's current quantity instead. For a
 * query joining `ticket_items` to its `working_order_lines` row.
 */
export const firedQuantity = sql<number>`coalesce(${ticketItems.quantity}, ${workingOrderLines.quantity})`;
/**
 * Whether part of a ticket item's fired quantity is still to be served. Ticket quantities already
 * exclude service cancellations, so serving consumes only that active work. For a query joining
 * `ticket_items` to its `working_order_lines` row.
 */
export function leftToServe(): SQL {
  return gt(firedQuantity, workingOrderLines.servedQuantity);
}
/**
 * A ticket item still the kitchen's work, whatever its party. For a query joining `ticket_items` to
 * its `working_order_lines` and `working_orders` rows.
 */
export function kitchenWork(): SQL | undefined {
  return and(
    eq(ticketItems.madeHere, false),
    ne(workingOrders.status, "abandoned"),
    isNull(workingOrders.collectedAt),
    leftToServe(),
  );
}

/**
 * The `print_jobs` row was queued since its `ticket_items` dish was fired or last moved to its
 * station; never for a dish not fired.
 */
export function queuedSinceFiredHere(): SQL {
  return sql`${printJobs.createdAt} >= max(${ticketItems.firedAt}, coalesce(
    (select max(${ticketItemMoves.movedAt}) from ${ticketItemMoves}
      where ${ticketItemMoves.workingOrderLineId} = ${ticketItems.workingOrderLineId}
      and ${ticketItemMoves.toStationId} = ${ticketItems.stationId}),
    ${ticketItems.firedAt}))`;
}

/** Bounds the ticket joins by bills that have a ticket and are still awaiting handover. */
export function onUncollectedBill(): SQL {
  return inArray(
    workingOrderLines.workingOrderId,
    sql`(select ${workingOrders.id} from ${workingOrders} where ${workingOrders.collectedAt} is null and ${workingOrders.status} <> ${"abandoned"} and ${workingOrders.kitchenTicketed} = 1)`,
  );
}

export function liveKitchenDish(): SQL | undefined {
  return and(
    kitchenWork(),
    or(
      isNull(workingOrders.partyId),
      sql`exists (
        with recursive service_family(id, state, next) as (
          select id, state, merged_into_party_id from parties where id = ${workingOrders.partyId}
          union
          select p.id, p.state, p.merged_into_party_id
          from parties p join service_family f on p.id = f.next
        )
        select 1 from service_family where state = 'open'
      )`,
    ),
  );
}

/** For print_jobs j. A split can require copies from more than one bill. */
export function coveredByReprint(): SQL {
  return sql`not exists (
        select 1 from kitchen_print_job_lines l
        join working_order_lines on working_order_lines.id = l.working_order_line_id
        join working_orders on working_orders.id = working_order_lines.working_order_id
        join ticket_items on ticket_items.working_order_line_id = l.working_order_line_id
        where l.print_job_id = coalesce(j.resend_of, j.id) and ${kitchenWork()} and not exists (
          select 1 from kitchen_print_job_lines carried
          join kitchen_print_jobs link on link.print_job_id = carried.print_job_id
          join print_jobs copy on copy.id = carried.print_job_id
          where carried.working_order_line_id = l.working_order_line_id
            and link.station_id = ticket_items.station_id and link.reprint = 1
            and copy.rowid > j.rowid
            and (copy.printer_id = j.printer_id or not exists (
              select 1 from ${stationPrinterPairs}
              where ${stationPrinterPairs.stationId} = ticket_items.station_id
                and ${stationPrinterPairs.printerId} = j.printer_id
            ))
        )
      )`;
}
