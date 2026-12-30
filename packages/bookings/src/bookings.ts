// Booking operations run on the caller's transaction. Route handlers own authorization.
import "./errors.js";
import { usualStay } from "./stay.js";
import { createHash } from "node:crypto";
import {
  and,
  asc,
  eq,
  exists,
  getTableColumns,
  inArray,
  sql,
  type InferSelectModel,
  type SQL,
} from "drizzle-orm";
import {
  billAdvances,
  workingOrders,
  readVenueClock,
  billPayments,
  tableInService,
  diningTables,
  departments,
  floorZones,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  bookingPartyName,
  businessDayAt,
  businessDayOfLocal,
  isValidGuestCount,
  type Decimal,
} from "@waitron/shared";
import type {
  BookingAdvanceServices,
  BookingDocumentDelivery,
  ConfirmedAdvance,
  CoreServices,
  DescribedAdvance,
  IssueBookingAdvanceRequest,
} from "@waitron/module";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookings } from "./schema/bookings.js";

export type Booking = InferSelectModel<typeof bookings>;

export type BookingPayment = DescribedAdvance;

/** `tableName` is the assigned table's current label, or a removed table's kept name. */
export type ListedBooking = Booking & { tableName: string | null; payments: BookingPayment[] };

export interface CreateBookingInput {
  departmentId?: string;
  bookingDate: string;
  bookingTime: string;
  partySize: number;
  contactName: string;
  contactPhone?: string;
  notes?: string;
  tableId?: string;
  createdBy: string;
}

/** A field left `undefined` is untouched; `null` clears a nullable one. */
export interface UpdateBookingPatch {
  departmentId?: string;
  bookingDate?: string;
  bookingTime?: string;
  partySize?: number;
  contactName?: string;
  contactPhone?: string | null;
  notes?: string | null;
  tableId?: string | null;
}

/**
 * The column is plain text and `routes.ts`'s `TIME_HHMM` accepts `HH:MM` and `HH:MM:SS`, so every
 * write stores `HH:MM:SS`: otherwise one time would have two stored spellings and an equality read
 * could miss a booking.
 */
function storedTime(value: string): string {
  return value.length === 5 ? `${value}:00` : value;
}

export async function bookingDepartment(tx: Transaction, departmentId?: string, tableId?: string) {
  const active = eq(departments.active, true);
  if (tableId !== undefined || departmentId === undefined) {
    const choices = await tx
      .selectDistinct({ id: departments.id })
      .from(diningTables)
      .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
      .innerJoin(departments, eq(departments.id, floorZones.departmentId))
      .where(
        and(
          active,
          tableInService(diningTables.id),
          tableId === undefined ? undefined : eq(diningTables.id, tableId),
        ),
      )
      .limit(2);
    const chosen = choices[0]?.id;
    if (
      tableId !== undefined &&
      (!chosen || (departmentId !== undefined && departmentId !== chosen))
    )
      throw new AppError("table.not_found", { tableId });
    if (choices.length > 1) throw new AppError("booking.department_required", {});
    if (chosen) return chosen;
  }
  const [department] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(
      and(
        active,
        departmentId === undefined
          ? eq(departments.isDefault, true)
          : eq(departments.id, departmentId),
      ),
    );
  if (!department) throw new AppError("booking.department_required", {});
  return department.id;
}

function requireValidBooking(fields: { partySize?: number; contactName?: string }): void {
  if (fields.partySize !== undefined && !isValidGuestCount(fields.partySize)) {
    throw new AppError("booking.invalid", { partySize: fields.partySize });
  }
  if (fields.contactName !== undefined && fields.contactName.trim() === "") {
    throw new AppError("booking.invalid", { field: "contactName" });
  }
}

async function requireTableOnLayout(
  tx: Transaction,
  check: CoreServices["bookingTableOffLayout"] | undefined,
  slot: { tableId: string; date: string; time: string },
): Promise<void> {
  const layoutName = await check?.(tx, slot);
  if (layoutName !== undefined) {
    throw new AppError("booking.table_off_layout", { field: "tableId", layoutName });
  }
}

async function requireArrival(
  tx: Transaction,
  room: CoreServices["bookingRoom"],
  date: string,
  time: string,
) {
  const arrival = await room.arrival(tx, { date, time });
  if (!arrival) throw new AppError("booking.invalid", { field: "bookingTime" });
  return { businessDay: arrival.businessDay, ...usualStay(arrival.instant) };
}

export async function createBooking(
  tx: Transaction,
  input: CreateBookingInput,
  checkLayout: CoreServices["bookingTableOffLayout"] | undefined,
  room: CoreServices["bookingRoom"],
): Promise<{ id: string }> {
  requireValidBooking(input);
  const time = storedTime(input.bookingTime);
  const stay = await requireArrival(tx, room, input.bookingDate, time);
  const departmentId = await bookingDepartment(tx, input.departmentId, input.tableId);
  if (input.tableId !== undefined) {
    await requireTableOnLayout(tx, checkLayout, {
      tableId: input.tableId,
      date: input.bookingDate,
      time,
    });
  }
  const [row] = await tx
    .insert(bookings)
    .values({
      ...stay,
      departmentId,
      bookingDate: input.bookingDate,
      bookingTime: time,
      partySize: input.partySize,
      contactName: input.contactName,
      contactPhone: input.contactPhone ?? null,
      notes: input.notes ?? null,
      tableId: input.tableId ?? null,
      createdBy: input.createdBy,
    })
    .returning({ id: bookings.id });
  return { id: row!.id };
}

/** The bookings `which` keeps, each with its table's name, by time within a day. */
export function bookingsWhere(tx: Transaction, which: SQL) {
  return tx
    .select({
      ...getTableColumns(bookings),
      tableName: sql<string | null>`coalesce(${diningTables.label}, ${bookings.tableLabel})`,
    })
    .from(bookings)
    .leftJoin(diningTables, eq(diningTables.id, bookings.tableId))
    .where(which)
    .orderBy(asc(bookings.arrivesAt), asc(bookings.id));
}

export function bookingsOnDay(tx: Transaction, date: string) {
  return bookingsWhere(tx, eq(bookings.businessDay, date));
}

/** `rows` in their order, each with its payments. */
export async function withPayments<T extends { id: string }>(
  tx: Transaction,
  rows: readonly T[],
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<(T & { payments: BookingPayment[] })[]> {
  const links =
    rows.length === 0
      ? []
      : await tx
          .select({
            bookingId: bookingAdvances.bookingId,
            saleId: bookingAdvances.advanceSaleId,
          })
          .from(bookingAdvances)
          .where(
            inArray(
              bookingAdvances.bookingId,
              rows.map((row) => row.id),
            ),
          )
          .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
  const described =
    links.length === 0
      ? []
      : await core.describeAdvances(
          tx,
          links.map((link) => link.saleId),
        );
  const payments = new Map<string, BookingPayment[]>();
  links.forEach((link, i) => {
    payments.set(link.bookingId, [...(payments.get(link.bookingId) ?? []), described[i]!]);
  });
  return rows.map((row) => ({ ...row, payments: payments.get(row.id) ?? [] }));
}

export async function listBookings(
  tx: Transaction,
  { date }: { date: string },
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking[]> {
  return withPayments(tx, await bookingsOnDay(tx, date), core);
}

/** One booking as {@link listBookings} gives it. */
export async function readListedBooking(
  tx: Transaction,
  id: string,
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking> {
  const [row] = await withPayments(tx, await bookingsWhere(tx, eq(bookings.id, id)), core);
  if (!row) throw new AppError("booking.not_found", { bookingId: id });
  return row;
}

export interface RecordBookingAdvanceInput {
  amount: Decimal;
  place: string;
  note?: string;
  receivedOn: string;
  invoice: IssueBookingAdvanceRequest["invoice"];
  /** Absent or null: no way was chosen. */
  delivery?: BookingDocumentDelivery | null;
  recordedBy: string;
  /** One per opening of the dashboard's Record a payment, kept across its retries. */
  submissionId: string;
}

function advanceFingerprint(id: string, input: RecordBookingAdvanceInput): string {
  const { invoice } = input;
  const recipient =
    invoice.kind === "full"
      ? [
          invoice.recipient.taxId,
          invoice.recipient.legalName,
          invoice.recipient.address,
          invoice.recipient.countryCode,
          invoice.recipient.identifierType ?? null,
          invoice.recipient.identifierCountryCode ?? null,
        ]
      : null;
  const delivery = input.delivery ?? null;
  const way =
    delivery === null
      ? null
      : [delivery.medium, delivery.medium === "print" ? delivery.printerId : delivery.recipient];
  return createHash("sha256")
    .update(
      JSON.stringify([
        id,
        input.amount,
        input.place,
        input.note ?? null,
        input.receivedOn,
        invoice.kind,
        recipient,
        way,
      ]),
    )
    .digest("hex");
}

/** Refuses a payment naming no way for its document while there is one to choose; with none, the
 * payment is still recorded. */
async function requireWayChosen(
  tx: Transaction,
  kind: IssueBookingAdvanceRequest["invoice"]["kind"],
  tableId: string | null,
  core: Pick<BookingAdvanceServices, "readBookingPaymentDelivery">,
): Promise<void> {
  const ways = await core.readBookingPaymentDelivery(tx, tableId);
  const { printers } = kind === "ticket" ? ways.receipt : ways.invoice;
  if (ways.emailAvailable || printers.length > 0)
    throw new AppError("management.request_invalid", { field: "delivery" });
}

export async function pendingReaderPayment(tx: Transaction, id: string) {
  const [pending] = await tx
    .select({
      billId: workingOrders.id,
      submissionId: billPayments.submissionId,
      applied: billPayments.applied,
      createdAt: billPayments.createdAt,
    })
    .from(workingOrders)
    .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
    .where(and(eq(workingOrders.advanceBookingId, id), eq(billPayments.state, "pending")))
    .limit(1);
  if (!pending) return undefined;
  return {
    billId: pending.billId,
    submissionId: pending.submissionId,
    amount: centsToDecimal(pending.applied),
    createdAt: pending.createdAt,
  };
}

async function pendingCard(
  tx: Transaction,
  id: string,
  onPending: "refuse" | "keep_open" = "refuse",
): Promise<boolean> {
  const pending = await pendingReaderPayment(tx, id);
  if (pending && onPending === "refuse") throw new AppError("booking.payments_changed", {});
  return pending !== undefined;
}

/**
 * Issues a payment a booked booking received before its day, and links its sale to the booking.
 * A submission id already used answers its first payment when the request is the same, before any
 * other check, and is `submission.id_reused` otherwise.
 */
export async function recordBookingAdvance(
  tx: Transaction,
  id: string,
  input: RecordBookingAdvanceInput,
  core: Pick<BookingAdvanceServices, "issueBookingAdvance" | "readBookingPaymentDelivery">,
): Promise<{ saleId: string }> {
  const fingerprint = advanceFingerprint(id, input);
  const [earlier] = await tx
    .select({ saleId: bookingAdvances.advanceSaleId, fingerprint: bookingAdvances.fingerprint })
    .from(bookingAdvances)
    .where(eq(bookingAdvances.submissionId, input.submissionId));
  if (earlier !== undefined) {
    if (earlier.fingerprint !== fingerprint) {
      throw new AppError("submission.id_reused", { submissionId: input.submissionId });
    }
    return { saleId: earlier.saleId };
  }
  const booking = await getBooking(tx, id);
  if (booking === undefined) {
    throw new AppError("booking.not_found", { bookingId: id });
  }
  if (booking.status !== "booked") {
    throw new AppError("booking.invalid_transition", { bookingId: id });
  }
  await pendingCard(tx, id);
  const delivery = input.delivery ?? null;
  if (delivery === null) await requireWayChosen(tx, input.invoice.kind, booking.tableId, core);
  const { saleId } = await core.issueBookingAdvance(tx, {
    bookingId: id,
    tableId: booking.tableId,
    amount: input.amount,
    place: input.place,
    note: input.note,
    receivedOn: input.receivedOn,
    bookingDate: booking.bookingDate,
    partySize: booking.partySize,
    invoice: input.invoice,
    delivery,
    operatorId: input.recordedBy,
  });
  await storeBookingAdvance(tx, {
    bookingId: id,
    advanceSaleId: saleId,
    recordedBy: input.recordedBy,
    submissionId: input.submissionId,
    fingerprint,
  });
  return { saleId };
}

/** Whether `saleId` is one of the booking's payments. */
export async function isBookingAdvance(
  tx: Transaction,
  id: string,
  saleId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: bookingAdvances.id })
    .from(bookingAdvances)
    .where(and(eq(bookingAdvances.bookingId, id), eq(bookingAdvances.advanceSaleId, saleId)));
  return row !== undefined;
}

export async function getBooking(tx: Transaction, id: string): Promise<Booking | undefined> {
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id));
  return row;
}

export function updateBooking(
  tx: Transaction,
  id: string,
  patch: UpdateBookingPatch & { bookingDate?: never; bookingTime?: never },
  checkLayout?: CoreServices["bookingTableOffLayout"],
): Promise<void>;
export function updateBooking(
  tx: Transaction,
  id: string,
  patch: UpdateBookingPatch,
  checkLayout: CoreServices["bookingTableOffLayout"] | undefined,
  room: CoreServices["bookingRoom"],
): Promise<void>;
export async function updateBooking(
  tx: Transaction,
  id: string,
  patch: UpdateBookingPatch,
  checkLayout?: CoreServices["bookingTableOffLayout"],
  room?: CoreServices["bookingRoom"],
): Promise<void> {
  requireValidBooking(patch);
  const time = patch.bookingTime === undefined ? undefined : storedTime(patch.bookingTime);
  let stay: Awaited<ReturnType<typeof requireArrival>> | undefined;
  let departmentId: string | undefined;
  let tableLabel: null | undefined;
  if (
    patch.departmentId !== undefined ||
    patch.tableId !== undefined ||
    patch.bookingDate !== undefined ||
    time !== undefined
  ) {
    const [stored] = await tx
      .select({
        bookingDate: bookings.bookingDate,
        bookingTime: bookings.bookingTime,
        tableId: bookings.tableId,
        status: bookings.status,
      })
      .from(bookings)
      .where(eq(bookings.id, id));
    const tableId = patch.tableId === undefined ? (stored?.tableId ?? null) : patch.tableId;
    const tableChanges = patch.tableId !== undefined && patch.tableId !== (stored?.tableId ?? null);
    const dateChanges =
      patch.bookingDate !== undefined && patch.bookingDate !== stored?.bookingDate;
    if (patch.departmentId !== undefined || (tableId !== null && (tableChanges || dateChanges))) {
      departmentId = await bookingDepartment(tx, patch.departmentId, tableId ?? undefined);
    }
    const timeChanges = time !== undefined && time !== stored?.bookingTime;
    if (room && stored?.status === "booked" && (dateChanges || timeChanges)) {
      stay = await requireArrival(
        tx,
        room,
        patch.bookingDate ?? stored.bookingDate,
        time ?? stored.bookingTime,
      );
    }
    if (
      stored?.status === "booked" &&
      tableId !== null &&
      (tableChanges || dateChanges || timeChanges)
    ) {
      await requireTableOnLayout(tx, checkLayout, {
        tableId,
        date: patch.bookingDate ?? stored.bookingDate,
        time: time ?? stored.bookingTime,
      });
    }
    if (tableChanges) {
      tableLabel = null;
    }
  }
  const updated = await tx
    .update(bookings)
    .set({
      // Drizzle skips an `undefined` value, leaving that column untouched.
      ...stay,
      departmentId,
      bookingDate: patch.bookingDate,
      bookingTime: time,
      partySize: patch.partySize,
      contactName: patch.contactName,
      contactPhone: patch.contactPhone,
      notes: patch.notes,
      tableId: patch.tableId,
      tableLabel,
    })
    .where(and(eq(bookings.id, id), eq(bookings.status, "booked")))
    .returning({ id: bookings.id });
  if (updated.length === 0) {
    const [row] = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, id));
    if (row === undefined) {
      throw new AppError("booking.not_found", { bookingId: id });
    }
    throw new AppError("booking.invalid_transition", { bookingId: id });
  }
}

export async function advanceStatus(
  tx: Transaction,
  id: string,
  from: readonly ("booked" | "seated" | "completed" | "no_show" | "cancelled")[],
  to: "seated" | "completed" | "no_show" | "cancelled",
  onPending: "refuse" | "keep_open" = "refuse",
): Promise<void> {
  if (to !== "seated" && (await pendingCard(tx, id, onPending))) return;
  const updated = await tx
    .update(bookings)
    .set({ status: to })
    .where(and(eq(bookings.id, id), inArray(bookings.status, from)))
    .returning({ id: bookings.id });
  if (updated.length > 0) {
    return;
  }
  const [row] = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, id));
  if (row === undefined) {
    throw new AppError("booking.not_found", { bookingId: id });
  }
  throw new AppError("booking.invalid_transition", { bookingId: id });
}

/** Who closes a booking, what their confirmation named, and the core verb that credits it. */
export interface BookingCloser {
  core: Pick<BookingAdvanceServices, "creditBookingAdvances">;
  /** The waiting payments the person confirmed; `[]` when nothing was asked. */
  payments: readonly ConfirmedAdvance[];
  /** The session whose person the corrective's `sale.rectify` check reads. */
  managementSessionId: string;
  personId: string;
  /** Keep or give back the payments `payments` names. */
  deposit?: "keep" | "give_back";
  place?: string;
  note?: string;
}

/** A payment a close credited, its corrective's invoice number, and whether an email of that
 * corrective is on its way. */
export interface ClosedPayment {
  saleId: string;
  invoiceNumber: string;
  emailed: boolean;
}

// Callers move the status first, so a booking in the wrong state is refused before the credit. A
// booking that never received a payment, closed confirming none, does not ask core.
async function closeWithPayments(
  tx: Transaction,
  id: string,
  by: BookingCloser,
  outcome: "kept" | "given_back",
): Promise<ClosedPayment[]> {
  const saleIds = await bookingSaleIds(tx, id);
  if (saleIds.length === 0 && by.payments.length === 0) return [];
  const credited = await by.core.creditBookingAdvances(tx, {
    saleIds,
    payments: by.payments,
    ...(by.place === undefined ? {} : { place: by.place, note: by.note }),
    outcome,
    authz: { managementSessionId: by.managementSessionId },
    personId: by.personId,
  });
  return credited.map(({ saleId, invoiceNumber, emailed }) => ({ saleId, invoiceNumber, emailed }));
}

/** The choice for the payments `by` names, required when it names any. */
function outcomeOf(by: BookingCloser): "kept" | "given_back" {
  if (by.payments.length > 0 && by.deposit === undefined) {
    throw new AppError("management.request_invalid", { field: "deposit" });
  }
  return by.deposit === "give_back" ? "given_back" : "kept";
}

/** Every status Cancel closes from, which includes No-show's. */
const CANCELLABLE: readonly (typeof bookings.$inferSelect)["status"][] = ["booked", "seated"];

function linkedPayment(tx: Transaction) {
  return exists(
    tx
      .select({ id: bookingAdvances.id })
      .from(bookingAdvances)
      .innerJoin(billAdvances, eq(billAdvances.advanceSaleId, bookingAdvances.advanceSaleId))
      .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
      .where(
        and(
          eq(bookingAdvances.bookingId, bookings.id),
          // Reopening moves the payment but leaves the booking and advance on the printed bill.
          eq(billAdvances.workingOrderId, bookings.tabId),
        ),
      ),
  );
}

export async function completeSeatedBill(
  tx: Transaction,
  billId: string,
  stillWaiting: (saleIds: readonly string[]) => Promise<boolean>,
): Promise<void> {
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, new Date());
  const paying = await tx
    .selectDistinct({
      id: bookings.id,
      status: bookings.status,
      date: bookings.bookingDate,
      time: bookings.bookingTime,
    })
    .from(billPayments)
    .innerJoin(billAdvances, eq(billAdvances.billPaymentId, billPayments.id))
    .innerJoin(bookingAdvances, eq(bookingAdvances.advanceSaleId, billAdvances.advanceSaleId))
    .innerJoin(bookings, eq(bookings.id, bookingAdvances.bookingId))
    .where(
      and(eq(billPayments.workingOrderId, billId), inArray(bookings.status, ["booked", "seated"])),
    );
  for (const { id, status, date, time } of paying) {
    if (status === "booked" && businessDayOfLocal(clock, date, time) > today) continue;
    if (!(await stillWaiting(await bookingSaleIds(tx, id)))) await completeAfterUse(tx, id);
  }
}

export async function cancelBooking(
  tx: Transaction,
  id: string,
  by: BookingCloser,
): Promise<ClosedPayment[]> {
  const outcome = outcomeOf(by);
  const linked = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.id, id), linkedPayment(tx)))
    .get();
  if (linked) throw new AppError("booking.invalid_transition", { bookingId: id });
  await advanceStatus(tx, id, CANCELLABLE, "cancelled");
  return closeWithPayments(tx, id, by, outcome);
}

export async function markNoShow(
  tx: Transaction,
  id: string,
  by: BookingCloser,
): Promise<ClosedPayment[]> {
  const outcome = outcomeOf(by);
  await advanceStatus(tx, id, ["booked"], "no_show");
  return closeWithPayments(tx, id, by, outcome);
}

/**
 * Refund…: gives back whole the booking's payment `saleId`, which must be one of its own, once
 * `payment` names what is left of it.
 */
export async function refundBookingPayment(
  tx: Transaction,
  id: string,
  saleId: string,
  by: {
    core: Pick<BookingAdvanceServices, "giveBackBookingAdvance">;
    payment: ConfirmedAdvance;
    place: string;
    note?: string;
    /** The session whose person the corrective's `sale.rectify` check reads. */
    managementSessionId: string;
    personId: string;
  },
): Promise<ClosedPayment[]> {
  if (!(await isBookingAdvance(tx, id, saleId))) {
    throw new AppError("management.request_invalid", { field: "saleId" });
  }
  if (by.place === "already_returned" && (await getBooking(tx, id))?.status !== "completed")
    throw new AppError("booking.invalid_transition", { bookingId: id });
  const credited = await by.core.giveBackBookingAdvance(tx, {
    saleId,
    payment: by.payment,
    place: by.place,
    note: by.note,
    authz: { managementSessionId: by.managementSessionId },
    personId: by.personId,
  });
  return credited.map(({ saleId, invoiceNumber, emailed }) => ({ saleId, invoiceNumber, emailed }));
}

export async function completeBooking(tx: Transaction, id: string): Promise<void> {
  await advanceStatus(tx, id, ["seated"], "completed");
}

export async function completeAfterUse(tx: Transaction, id: string): Promise<void> {
  await advanceStatus(tx, id, ["booked", "seated"], "completed", "keep_open");
}

/**
 * Seats the party at the requested table, or the booking's own, for the booking's size, and links
 * the party's tab to the booking. `seatedBy` is the person seating it.
 */
export async function seatBooking(
  tx: Transaction,
  id: string,
  req: { tableId?: string; seatedBy: string },
  core: CoreServices,
): Promise<{ tabId: string }> {
  const booking = await getBooking(tx, id);
  if (booking === undefined) {
    throw new AppError("booking.not_found", { bookingId: id });
  }
  if (booking.status !== "booked") {
    throw new AppError("booking.invalid_transition", { bookingId: id });
  }
  const tableId = req.tableId ?? booking.tableId;
  if (tableId === null || tableId === undefined) {
    throw new AppError("booking.table_required", {});
  }
  await bookingDepartment(tx, booking.departmentId, tableId);
  // A throw from or after `seatTable` relies on the caller's transaction to roll back what it
  // opened.
  await core.bookingAdvances.refuseLiveBookingRefund(tx, id);
  const { tabId } = await core.seatTable(tx, {
    tableId,
    guestCount: booking.partySize,
    operatorId: req.seatedBy,
    name: bookingPartyName(booking.contactName),
  });
  await linkSeatedBooking(tx, id, tableId, tabId);
  const saleIds = await bookingSaleIds(tx, id);
  if (saleIds.length)
    await core.bookingAdvances.applySeatedAdvances(tx, tabId, req.seatedBy, saleIds);
  return { tabId };
}

export async function linkSeatedBooking(
  tx: Transaction,
  id: string,
  tableId: string,
  tabId: string,
): Promise<void> {
  const seated = await tx
    .update(bookings)
    .set({ tableId, tabId, status: "seated" })
    .where(and(eq(bookings.id, id), eq(bookings.status, "booked")))
    .returning({ id: bookings.id });
  if (seated.length === 0) {
    throw new AppError("booking.invalid_transition", { bookingId: id });
  }
}

export async function bookingSaleIds(tx: Transaction, id: string): Promise<string[]> {
  const links = await tx
    .select({ saleId: bookingAdvances.advanceSaleId })
    .from(bookingAdvances)
    .where(eq(bookingAdvances.bookingId, id))
    .orderBy(asc(bookingAdvances.createdAt), asc(bookingAdvances.id));
  return links.map((link) => link.saleId);
}

export async function storeBookingAdvance(
  tx: Transaction,
  advance: typeof bookingAdvances.$inferInsert,
): Promise<void> {
  await tx.insert(bookingAdvances).values(advance);
}
