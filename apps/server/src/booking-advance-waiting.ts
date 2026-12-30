import { and, eq, isNull } from "drizzle-orm";
import { partyTables, type Transaction } from "@waitron/db";
import type { BookingPayments, CustomerBookings, WaitingBookingPayment } from "@waitron/module";
import type { Decimal } from "@waitron/shared";
import { money } from "./bill-allocation.js";
import { advancesLeftWaiting, currentDocuments } from "./booking-advance-left.js";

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
  bill?: string,
): Promise<WaitingBookingAdvance[]> {
  return stillWaiting(tx, await listedPayments(tx, seats, now), bill);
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
  bill?: string,
): Promise<WaitingBookingAdvance[]> {
  const left = await advancesLeftWaiting(
    tx,
    listed.map(({ saleId }) => saleId),
    bill,
  );
  return listed.flatMap((payment) => {
    const amount = left.get(payment.saleId);
    return amount === undefined ? [] : [{ payment, left: amount }];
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
  bill?: string,
): Promise<WaitingBookingPaymentView[]> {
  const waiting = await waitingBookingAdvances(tx, seats, now, bill);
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

/** Who made each of the bookings' payments `saleIds`, named as Pay does, by its sale; one whose
 * document has no customer has an entry only with `customers`. */
export async function bookingPayers(
  tx: Transaction,
  saleIds: readonly string[],
  customers: CustomerBookings | undefined,
): Promise<Map<string, string>> {
  const payers = new Map<string, string>();
  if (saleIds.length === 0) return payers;
  const documents = await currentDocuments(tx, saleIds);
  const unnamed = saleIds.filter((id) => documents.get(id)!.customer === null);
  const booked = unnamed.length ? await customers?.find(tx, unnamed) : undefined;
  for (const id of saleIds) {
    const payer =
      documents.get(id)!.customer ??
      booked?.found.find((booking) => booking.id === booked.bookingOf.get(id))?.contactName;
    if (payer !== undefined) payers.set(id, payer);
  }
  return payers;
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
