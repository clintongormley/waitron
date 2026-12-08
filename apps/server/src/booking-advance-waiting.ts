import { and, eq, inArray, isNull } from "drizzle-orm";
import { billAdvances, partyTables, type Transaction } from "@waitron/db";
import type { BookingPayments, WaitingBookingPayment } from "@waitron/module";
import { compareDecimal, type Decimal } from "@waitron/shared";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { money, ZERO } from "./bill-allocation.js";
import { currentDocuments } from "./booking-advance.js";

export interface WaitingBookingAdvance {
  payment: WaitingBookingPayment;
  left: Decimal;
}

/**
 * The `seats`' payments at `now` that no bill has taken off and whose correctives leave something,
 * with what is left of each, in the seats' order.
 */
export async function waitingBookingAdvances(
  tx: Transaction,
  seats: readonly BookingPayments[],
  now: Date,
): Promise<WaitingBookingAdvance[]> {
  return stillWaiting(tx, await listedPayments(tx, seats, now));
}

async function listedPayments(
  tx: Transaction,
  seats: readonly BookingPayments[],
  now: Date,
): Promise<WaitingBookingPayment[]> {
  const listed: WaitingBookingPayment[] = [];
  for (const seat of seats) listed.push(...(await seat.waiting(tx, now)));
  return listed;
}

/** Of `listed`, those no bill has taken off and whose correctives leave something. */
async function stillWaiting(
  tx: Transaction,
  listed: readonly WaitingBookingPayment[],
): Promise<WaitingBookingAdvance[]> {
  if (listed.length === 0) return [];
  const taken = new Set(
    (
      await tx
        .select({ saleId: billAdvances.advanceSaleId })
        .from(billAdvances)
        .where(
          inArray(
            billAdvances.advanceSaleId,
            listed.map(({ saleId }) => saleId),
          ),
        )
    ).map(({ saleId }) => saleId),
  );
  const open = listed.filter(({ saleId }) => !taken.has(saleId));
  if (open.length === 0) return [];
  const own = await advanceOwnGroups(
    tx,
    open.map(({ saleId }) => saleId),
  );
  return open.flatMap((payment) => {
    const left = own.get(payment.saleId)?.gross;
    return left === undefined || compareDecimal(left, ZERO) <= 0 ? [] : [{ payment, left }];
  });
}

async function partyTableIds(tx: Transaction, partyId: string): Promise<Set<string>> {
  return new Set(
    (
      await tx
        .select({ tableId: partyTables.tableId })
        .from(partyTables)
        .where(and(eq(partyTables.partyId, partyId), isNull(partyTables.leftAt)))
    ).map(({ tableId }) => tableId),
  );
}

/** A booking's payment as Pay lists it. */
export interface WaitingBookingPaymentView {
  saleId: string;
  /** Its current document's number: a ticket made a full invoice reads as that invoice. */
  invoiceNumber: string;
  /** The current document's customer, else the booking's contact. */
  payer: string;
  /** Venue-local `YYYY-MM-DD`, as the booking reads now. */
  bookingDate: string;
  partySize: number;
  left: Decimal;
  /** The booking's table is one this bill's party sits at. */
  atThisTable: boolean;
  kind: "ticket" | "full";
}

/** {@link waitingBookingAdvances} for Pay on a bill of party `partyId`: its tables' first. */
export async function readWaitingBookingPayments(
  tx: Transaction,
  seats: readonly BookingPayments[],
  partyId: string | null,
  now: Date,
): Promise<WaitingBookingPaymentView[]> {
  const waiting = await waitingBookingAdvances(tx, seats, now);
  if (waiting.length === 0) return [];
  const tables = partyId === null ? new Set<string>() : await partyTableIds(tx, partyId);
  const documents = await currentDocuments(
    tx,
    waiting.map(({ payment }) => payment.saleId),
  );
  const views = waiting.map(({ payment, left }): WaitingBookingPaymentView => {
    const document = documents.get(payment.saleId)!;
    return {
      saleId: payment.saleId,
      invoiceNumber: document.invoiceNumber,
      payer: document.customer ?? payment.contactName,
      bookingDate: payment.bookingDate,
      partySize: payment.partySize,
      left: money(left),
      atThisTable: payment.tableId !== null && tables.has(payment.tableId),
      kind: document.kind,
    };
  });
  return [
    ...views.filter((view) => view.atThisTable),
    ...views.filter((view) => !view.atThisTable),
  ];
}

/** Whether a booking's payment waits at `now` for a booking at one of party `partyId`'s tables. */
export async function bookingPaymentWaitsAtParty(
  tx: Transaction,
  seats: readonly BookingPayments[],
  partyId: string,
  now: Date,
): Promise<boolean> {
  const tables = await partyTableIds(tx, partyId);
  if (tables.size === 0) return false;
  const atParty = (await listedPayments(tx, seats, now)).filter(
    ({ tableId }) => tableId !== null && tables.has(tableId),
  );
  return (await stillWaiting(tx, atParty)).length > 0;
}
