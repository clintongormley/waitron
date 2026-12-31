// Booking operations run on the caller's transaction. Route handlers own authorization.
import "./errors.js";
import { bookingsWhere, heldTables, insertTables } from "./booking-rows.js";
export { bookingsWhere, heldTables };
import { SAVE_STEPS, settleRoom } from "./settle-room.js";
import { usualStay, usualStayAt } from "./stay.js";
import { venueWallClockAt } from "./wall-clock.js";
import { createHash } from "node:crypto";
import { and, asc, eq, exists, inArray, or, type InferSelectModel } from "drizzle-orm";
import {
  noteChange,
  billAdvances,
  billPayments,
  tableInService,
  diningTables,
  departments,
  floorZones,
  readVenueClock,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  addDay,
  bookingPartyName,
  businessDayBounds,
  cutoverForBusinessDay,
  isValidGuestCount,
  keepsSetEnd,
  type BusinessDayClock,
  type BusinessDayBounds,
  type Decimal,
} from "@waitron/shared";
import type {
  BookingAdvanceServices,
  BookingDocumentDelivery,
  ConfirmedAdvance,
  CoreServices,
  CustomerBooking,
  DescribedAdvance,
  IssueBookingAdvanceRequest,
} from "@waitron/module";
import { bookingAdvances } from "./schema/booking-advances.js";
import { bookingTables, bookings } from "./schema/bookings.js";

export type Booking = InferSelectModel<typeof bookings> & Pick<CustomerBooking, "tables">;

export type BookingPayment = DescribedAdvance;

export type ListedBooking = Booking & { payments: BookingPayment[]; seatDay?: BusinessDayBounds };

async function assignTables(tx: Transaction, bookingId: string, ids: string[]) {
  await tx.delete(bookingTables).where(eq(bookingTables.bookingId, bookingId));
  await insertTables(tx, bookingId, ids);
}

interface BookingEnd {
  until?: string;
  /** The arrival time `until` was set for, when the booking now arrives at another. */
  untilFor?: string;
}

export interface CreateBookingInput extends BookingEnd {
  tables?: string[] | null;
  zoneId?: string | null;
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
export interface UpdateBookingPatch extends BookingEnd {
  tables?: string[] | null;
  zoneId?: string | null;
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
          tableId === undefined ? eq(floorZones.orderStart, "table") : eq(diningTables.id, tableId),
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
    const [table] = await tx
      .select({ name: diningTables.label })
      .from(diningTables)
      .where(eq(diningTables.id, slot.tableId));
    throw new AppError("booking.table_off_layout", {
      field: "tableId",
      layoutName,
      tableName: table!.name,
    });
  }
}

async function requireOpenZones(
  tx: Transaction,
  room: CoreServices["bookingRoom"],
  ids: readonly string[],
  at: { departmentId: string; arrivesAt: string },
) {
  if (!ids.length) return;
  const closed = await room.closedZones(tx, {
    departmentId: at.departmentId,
    at: new Date(at.arrivesAt),
  });
  if (!closed.length) return;
  const held = await tx
    .select({ zoneId: diningTables.zoneId })
    .from(diningTables)
    .where(inArray(diningTables.id, [...ids]));
  const zone = closed.find(({ id }) => held.some(({ zoneId }) => zoneId === id));
  if (zone)
    throw new AppError("booking.zone_closed", { field: "tableId", closedZoneName: zone.name });
}

async function requireZone(tx: Transaction, departmentId: string, zoneId: string) {
  const [zone] = await tx
    .select({ id: floorZones.id })
    .from(floorZones)
    .where(
      and(
        eq(floorZones.id, zoneId),
        eq(floorZones.departmentId, departmentId),
        eq(floorZones.active, true),
      ),
    );
  if (!zone) throw new AppError("booking.invalid", { field: "zoneId" });
}

type SetEnd = { from: string; until: string; stored?: true };

/** `lostUntil` is a set end that no longer fits the arrival, which then gets its usual length. */
async function requireArrival(
  tx: Transaction,
  room: CoreServices["bookingRoom"],
  date: string,
  time: string,
  end?: SetEnd,
) {
  const arrival = await room.arrival(tx, { date, time });
  if (!arrival) throw new AppError("booking.invalid", { field: "bookingTime" });
  const { businessDay, instant } = arrival;
  const base = { businessDay, instant, time };
  if (!end) return { ...base, untilAt: null, lostUntil: null };
  const { until } = end;
  const dayStart = cutoverForBusinessDay(await readVenueClock(tx), businessDay);
  const kept = keepsSetEnd(end, time, dayStart);
  const ends =
    kept && (await room.arrival(tx, { date: until <= time ? addDay(date, 1) : date, time: until }));
  if (ends) return { ...base, untilAt: ends.instant.toISOString(), lostUntil: null };
  if (kept && !end.stored) throw new AppError("booking.invalid", { field: "until" });
  return { ...base, untilAt: null, lostUntil: until };
}

/** Two hours while the department is still to be said. */
async function stayFrom(
  tx: Transaction,
  departmentId: string | null,
  arrival: Awaited<ReturnType<typeof requireArrival>>,
) {
  const { businessDay, instant, time } = arrival;
  const usual = () =>
    departmentId === null
      ? usualStay(instant)
      : usualStayAt(tx, { departmentId, businessDay, time, arrival: instant });
  return {
    businessDay,
    arrivesAt: instant.toISOString(),
    untilAt: arrival.untilAt ?? (await usual()).untilAt,
  };
}

/** The end staff send. `untilFor` is the arrival it was set for, when that has changed since. */
const sentEnd = (time: string, { until, untilFor }: BookingEnd) =>
  until === undefined ? undefined : { from: untilFor ?? time, until };

export { SAVE_STEPS };

/** What saving a new booking stores, refused as the save refuses it. Reads only. */
export async function planNewBooking(
  tx: Transaction,
  input: Omit<CreateBookingInput, "contactName" | "createdBy"> & { contactName?: string },
  checkLayout: CoreServices["bookingTableOffLayout"] | undefined,
  room: CoreServices["bookingRoom"],
) {
  requireValidBooking(input);
  const time = storedTime(input.bookingTime);
  const end = sentEnd(time, input);
  const arrival = await requireArrival(tx, room, input.bookingDate, time, end);
  const ids = input.tables ?? (input.tableId ? [input.tableId] : []);
  const departmentId = await bookingDepartment(tx, input.departmentId, ids[0]);
  if (input.zoneId) await requireZone(tx, departmentId, input.zoneId);
  for (const tableId of ids) {
    if (tableId !== ids[0]) await bookingDepartment(tx, departmentId, tableId);
    await requireTableOnLayout(tx, checkLayout, {
      tableId,
      date: input.bookingDate,
      time,
    });
  }
  const stay = await stayFrom(tx, departmentId, arrival);
  await requireOpenZones(tx, room, ids, { departmentId, arrivesAt: stay.arrivesAt });
  const chosenBy = ids.length ? ("person" as const) : ("waitron" as const);
  return { time, stay, lostUntil: arrival.lostUntil, ids, departmentId, chosenBy };
}

export async function createBooking(
  tx: Transaction,
  input: CreateBookingInput,
  checkLayout: CoreServices["bookingTableOffLayout"] | undefined,
  room: CoreServices["bookingRoom"],
): Promise<{ id: string }> {
  const { time, stay, ids, departmentId, chosenBy } = await planNewBooking(
    tx,
    input,
    checkLayout,
    room,
  );
  const [row] = await tx
    .insert(bookings)
    .values({
      ...stay,
      wantedZoneId: input.zoneId,
      departmentId,
      chosenBy,
      bookingDate: input.bookingDate,
      bookingTime: time,
      partySize: input.partySize,
      contactName: input.contactName,
      contactPhone: input.contactPhone ?? null,
      notes: input.notes ?? null,
      createdBy: input.createdBy,
    })
    .returning({ id: bookings.id });
  await insertTables(tx, row!.id, ids);
  await settleRoom(tx, room, {
    departmentId,
    businessDay: stay.businessDay,
    now: new Date(),
    wanted: row!.id,
    steps: SAVE_STEPS,
  });
  return { id: row!.id };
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

export async function withSeatDays(
  tx: Transaction,
  rows: Booking[],
  venueClock?: BusinessDayClock,
) {
  if (!rows.some((row) => row.status === "booked")) return rows;
  const clock = venueClock ?? (await readVenueClock(tx));
  const days = new Map<string, BusinessDayBounds>();
  return rows.map((row) => {
    if (row.status !== "booked") return row;
    const seatDay = days.get(row.businessDay) ?? businessDayBounds(clock, row.businessDay);
    days.set(row.businessDay, seatDay);
    return { ...row, seatDay };
  });
}

export async function listBookings(
  tx: Transaction,
  { date, clock, calendar }: { date: string; clock?: BusinessDayClock; calendar?: boolean },
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking[]> {
  if (calendar)
    return withPayments(tx, await bookingsWhere(tx, eq(bookings.bookingDate, date)), core);
  const rows = await bookingsOnDay(tx, date);
  return withPayments(tx, await withSeatDays(tx, rows, clock), core);
}

export async function bookingsDiary(
  tx: Transaction,
  businessDay: string,
  core: Pick<CoreServices, "bookingRoom" | "bookingAdvances">,
  tables: boolean,
) {
  const clock = await readVenueClock(tx);
  const rows = await listBookings(tx, { date: businessDay, clock }, core.bookingAdvances);
  const booked = inArray(departments.id, [...new Set(rows.map((row) => row.departmentId))]);
  const names = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(tables ? or(eq(departments.active, true), booked) : booked)
    .orderBy(asc(departments.name));
  type Day = Awaited<ReturnType<CoreServices["bookingRoom"]["day"]>>;
  const days = new Map<string, Day & { id: string; name: string }>();
  for (const { id, name } of names) {
    const day = await core.bookingRoom.day(tx, { departmentId: id, businessDay });
    days.set(id, { id, name, ...day });
  }
  const arrivals = rows.map((row) => {
    const { name, periods } = days.get(row.departmentId)!;
    const at = Date.parse(row.arrivesAt);
    const period = periods.find((p) => p.startsAt.getTime() <= at && at < p.endsAt.getTime());
    return {
      ...row,
      diary: {
        timeZone: clock.timeZone,
        department: name,
        period: period?.name ?? null,
        periodStart: period?.startsAt.toISOString(),
      },
    };
  });
  return { bookings: arrivals, timeZone: clock.timeZone, rooms: [...days.values()] };
}

/** One booking as {@link listBookings} gives it. */
export async function readListedBooking(
  tx: Transaction,
  id: string,
  core: Pick<BookingAdvanceServices, "describeAdvances">,
): Promise<ListedBooking> {
  const found = await bookingsWhere(tx, eq(bookings.id, id));
  const [row] = await withPayments(tx, await withSeatDays(tx, found), core);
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
  const delivery = input.delivery ?? null;
  if (delivery === null)
    await requireWayChosen(tx, input.invoice.kind, booking.tables[0]?.id ?? null, core);
  const { saleId } = await core.issueBookingAdvance(tx, {
    bookingId: id,
    tableId: booking.tables[0]?.id ?? null,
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
  await tx.insert(bookingAdvances).values({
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
  const [row] = await bookingsWhere(tx, eq(bookings.id, id));
  return row;
}

async function openBooking(tx: Transaction, id: string) {
  const stored = await getBooking(tx, id);
  if (stored === undefined) throw new AppError("booking.not_found", { bookingId: id });
  if (stored.status !== "booked")
    throw new AppError("booking.invalid_transition", { bookingId: id });
  return stored;
}

type StoredStay = Pick<
  Booking,
  "departmentId" | "businessDay" | "bookingTime" | "arrivesAt" | "untilAt"
>;

const usualEnd = async (tx: Transaction, b: StoredStay, departmentId: string) =>
  (
    await usualStayAt(tx, {
      departmentId,
      businessDay: b.businessDay,
      time: b.bookingTime,
      arrival: new Date(b.arrivesAt),
    })
  ).untilAt;

/** Painting hours changes no booking already made, so its two hours are nobody's choice either. */
export const endSetByHand = async (tx: Transaction, stored: StoredStay) =>
  stored.untilAt !== usualStay(new Date(stored.arrivesAt)).untilAt &&
  stored.untilAt !== (await usualEnd(tx, stored, stored.departmentId));

async function movedArrival(
  tx: Transaction,
  room: CoreServices["bookingRoom"],
  stored: Booking,
  date: string,
  time: string,
  sent: BookingEnd,
) {
  let end: SetEnd | undefined = sentEnd(time, sent);
  if (!end && (await endSetByHand(tx, stored))) {
    const { time: until } = await venueWallClockAt(tx, new Date(stored.untilAt));
    end = { from: stored.bookingTime, until, stored: true };
  }
  return requireArrival(tx, room, date, time, end);
}

/** The stay an edit gives a booking; undefined where it keeps its own. */
async function editedStay(
  tx: Transaction,
  room: CoreServices["bookingRoom"] | undefined,
  stored: Booking,
  departmentId: string,
  slot: BookingEnd & { date: string; time: string },
) {
  const { bookingDate, bookingTime, businessDay, arrivesAt } = stored;
  const { date, time } = slot;
  if (room && (date !== bookingDate || time !== bookingTime || slot.until !== undefined)) {
    const arrival = await movedArrival(tx, room, stored, date, time, slot);
    return { stay: await stayFrom(tx, departmentId, arrival), lostUntil: arrival.lostUntil };
  }
  if (departmentId === stored.departmentId || (await endSetByHand(tx, stored)))
    return { stay: undefined, lostUntil: null };
  const untilAt = await usualEnd(tx, stored, departmentId);
  return { stay: { businessDay, arrivesAt, untilAt }, lostUntil: null };
}

/** The stay a new or edited booking gets at a date and time, before anything else is known. */
export async function planStay(
  tx: Transaction,
  slot: BookingEnd & {
    bookingId?: string;
    bookingDate: string;
    bookingTime: string;
    departmentId?: string;
    tables?: string[] | null;
  },
  room: CoreServices["bookingRoom"],
) {
  const time = storedTime(slot.bookingTime);
  const { bookingId, bookingDate: date } = slot;
  const stored = bookingId === undefined ? undefined : await openBooking(tx, bookingId);
  const tableId = slot.tables?.[0];
  const named = slot.departmentId ?? (tableId ? undefined : stored?.departmentId);
  const departmentId = await bookingDepartment(tx, named, tableId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "booking.department_required") return null;
    throw error;
  });
  if (stored) {
    const asked = { ...slot, date, time };
    const next = await editedStay(tx, room, stored, departmentId ?? stored.departmentId, asked);
    const { businessDay, arrivesAt, untilAt } = next.stay ?? stored;
    return { businessDay, arrivesAt, untilAt, lostUntil: next.lostUntil, departmentId };
  }
  const arrival = await requireArrival(tx, room, date, time, sentEnd(time, slot));
  const stay = await stayFrom(tx, departmentId, arrival);
  return { ...stay, lostUntil: arrival.lostUntil, departmentId };
}

/** What saving `patch` stores, refused as the save refuses it. Reads only. */
export async function planBookingUpdate(
  tx: Transaction,
  id: string,
  patch: UpdateBookingPatch & { move?: true },
  checkLayout: CoreServices["bookingTableOffLayout"] | undefined,
  room: CoreServices["bookingRoom"] | undefined,
) {
  requireValidBooking(patch);
  const time = patch.bookingTime === undefined ? undefined : storedTime(patch.bookingTime);
  let departmentId: string | undefined;
  const stored = await openBooking(tx, id);
  const held = stored.tables.flatMap(({ id }) => (id === null ? [] : [id]));
  const tableChanges =
    patch.tables !== undefined ||
    (patch.tableId !== undefined && (patch.move === true || patch.tableId !== (held[0] ?? null)));
  const dateChanges = patch.bookingDate !== undefined && patch.bookingDate !== stored.bookingDate;
  const timeChanges = time !== undefined && time !== stored.bookingTime;
  const replaceAutomatic =
    room && !tableChanges && stored.chosenBy === "waitron" && (dateChanges || timeChanges);
  const ids = tableChanges
    ? (patch.tables ?? (patch.tableId ? [patch.tableId] : []))
    : replaceAutomatic
      ? []
      : held;
  if (
    (patch.departmentId !== undefined && patch.departmentId !== stored.departmentId) ||
    (ids.length && (tableChanges || dateChanges))
  ) {
    departmentId = await bookingDepartment(tx, patch.departmentId, ids[0]);
  }
  const zoneChanges = patch.zoneId !== undefined && patch.zoneId !== stored.wantedZoneId;
  if (patch.zoneId) await requireZone(tx, departmentId ?? stored.departmentId, patch.zoneId);
  const nextDepartment = departmentId ?? stored.departmentId;
  const { stay, lostUntil } = await editedStay(tx, room, stored, nextDepartment, {
    ...patch,
    date: patch.bookingDate ?? stored.bookingDate,
    time: time ?? stored.bookingTime,
  });
  const chosenBy = tableChanges
    ? ids.length
      ? ("person" as const)
      : ("waitron" as const)
    : stored.chosenBy;
  if (tableChanges || dateChanges || timeChanges) {
    for (const tableId of ids) {
      if (departmentId && tableId !== ids[0]) await bookingDepartment(tx, departmentId, tableId);
      await requireTableOnLayout(tx, checkLayout, {
        tableId,
        date: patch.bookingDate ?? stored.bookingDate,
        time: time ?? stored.bookingTime,
      });
    }
    if (room)
      await requireOpenZones(tx, room, ids, {
        departmentId: nextDepartment,
        arrivesAt: (stay ?? stored).arrivesAt,
      });
  }
  const nextDay = stay?.businessDay ?? stored.businessDay;
  const movedDay = nextDay !== stored.businessDay || nextDepartment !== stored.departmentId;
  const arranges =
    tableChanges ||
    dateChanges ||
    timeChanges ||
    movedDay ||
    zoneChanges ||
    (stay !== undefined && stay.untilAt !== stored.untilAt) ||
    (patch.partySize !== undefined && patch.partySize !== stored.partySize);
  return {
    stored,
    time,
    stay,
    lostUntil,
    ids,
    departmentId,
    chosenBy,
    wantedZoneId:
      nextDepartment !== stored.departmentId
        ? (patch.zoneId ?? null)
        : patch.zoneId === undefined
          ? stored.wantedZoneId
          : patch.zoneId,
    assigns: tableChanges || replaceAutomatic,
    releasesAutomatic: replaceAutomatic && held.length > 0,
    nextDepartment,
    nextDay,
    movedDay,
    arranges,
  };
}

export function updateBooking(
  tx: Transaction,
  id: string,
  patch: UpdateBookingPatch & {
    move?: true;
    bookingDate?: never;
    bookingTime?: never;
    until?: never;
  },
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
  patch: UpdateBookingPatch & { move?: true },
  checkLayout?: CoreServices["bookingTableOffLayout"],
  room?: CoreServices["bookingRoom"],
): Promise<void> {
  const { stored, time, stay, ids, departmentId, chosenBy, wantedZoneId, ...next } =
    await planBookingUpdate(tx, id, patch, checkLayout, room);
  await tx
    .update(bookings)
    .set({
      // Drizzle skips an `undefined` value, leaving that column untouched.
      ...stay,
      wantedZoneId,
      departmentId,
      chosenBy,
      bookingDate: patch.bookingDate,
      bookingTime: time,
      partySize: patch.partySize,
      contactName: patch.contactName,
      contactPhone: patch.contactPhone,
      notes: patch.notes,
    })
    .where(eq(bookings.id, id));
  if (next.assigns) await assignTables(tx, id, ids);
  if (room && next.arranges) {
    const now = new Date();
    const { found } = await settleRoom(tx, room, {
      departmentId: next.nextDepartment,
      businessDay: next.nextDay,
      wanted: id,
      now,
      steps: SAVE_STEPS,
    });
    if (next.releasesAutomatic && !found)
      await noteChange(tx, { resources: [{ type: "bookings.released", id }] });
    if (next.movedDay)
      await settleRoom(tx, room, {
        departmentId: stored.departmentId,
        businessDay: stored.businessDay,
        now,
        steps: SAVE_STEPS,
      });
  }
}

export async function advanceStatus(
  tx: Transaction,
  id: string,
  from: readonly ("booked" | "seated" | "completed" | "no_show" | "cancelled")[],
  to: "seated" | "completed" | "no_show" | "cancelled",
): Promise<void> {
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

function linkedPayment(tx: Transaction, currentBillId?: string) {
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
          currentBillId === undefined ? undefined : eq(billPayments.workingOrderId, currentBillId),
        ),
      ),
  );
}

export async function completeSeatedBill(tx: Transaction, billId: string): Promise<void> {
  await tx
    .update(bookings)
    .set({ status: "completed" })
    .where(and(eq(bookings.status, "seated"), linkedPayment(tx, billId)));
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

/** Completes the booking `id` once a bill has used its payments; refuses unless booked or seated. */
export async function completeAfterUse(tx: Transaction, id: string): Promise<void> {
  await advanceStatus(tx, id, ["booked", "seated"], "completed");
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
  const bookedIds = booking.tables.flatMap(({ id }) => (id === null ? [] : [id]));
  const elsewhere = req.tableId !== undefined && !bookedIds.includes(req.tableId);
  const tableIds = elsewhere ? [req.tableId!] : bookedIds;
  if (!tableIds.length) throw new AppError("booking.table_required", {});
  for (const tableId of tableIds) await bookingDepartment(tx, booking.departmentId, tableId);
  const { tabId } = await core.seatTable(tx, {
    tableIds,
    guestCount: booking.partySize,
    operatorId: req.seatedBy,
    name: bookingPartyName(booking.contactName),
  });
  if (elsewhere) await linkSeatedBooking(tx, id, req.tableId!, tabId);
  else await markSeated(tx, id, tabId);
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
  await markSeated(tx, id, tabId);
  await assignTables(tx, id, [tableId]);
}

export async function markSeated(tx: Transaction, id: string, tabId: string): Promise<void> {
  const seated = await tx
    .update(bookings)
    .set({ tabId, status: "seated" })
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
