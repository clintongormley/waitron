import "./errors.js";
import {
  type Transaction,
  orderGroups,
  workingOrderLines,
  workingOrders,
  ticketItems,
  kitchenCourses,
  parties,
  lineServiceCancellations,
  standingDeparture,
  unpaidDepartures,
  persons,
  devices,
} from "@waitron/db";
import {
  staffPresentationName,
  thousandthsToDecimal,
  AppError,
  centsToDecimal,
  toScale,
  sumDecimals,
  MONEY_SCALE,
  QUANTITY_SCALE,
  divideDecimal,
  groupSummaryText,
  perDishOptionQuantity,
  type HardwareUnit,
} from "@waitron/shared";
import { inArray, and, eq, ne, asc, isNull, sql, or, type SQL } from "drizzle-orm";
import { initiatedItem, type KitchenPhase, initiatedAt, kitchenPhase } from "./kitchen-phase.js";
import { leftToServe, type TicketState } from "./kitchen-ticket-state.js";
import { courseForTill, readCourseFireNowZones } from "./kitchen.js";
import { type LineNutrition, readDisplayLineNutrition } from "./line-nutrition.js";
import {
  readLineCancellations,
  serviceQuantities,
  serviceCompletedAt,
} from "./line-service-state.js";
import {
  currentRevision,
  readGroupNumberLabels,
  groupNumberIdentity,
  nextGroupNumber,
} from "./order-group-records.js";
import { partyFamily } from "./parties.js";
import { notSetMenuLine } from "./set-menu-bill.js";
import { stillMovable } from "./station-move.js";
import { earliestTime, latestTime } from "./time-order.js";
import { dishesWithHeldExtra, isReleased, dishReleased } from "./working-order-serving.js";
import {
  readStaffDishUnits,
  staffUnitColumns,
  staffDishUnit,
  type StaffUnit,
} from "./staff-unit-names.js";

export interface OrderGroup {
  id: string;
  position: number;
  displayNumber: number;
  numberPartyId: string;
  numberPartyLabel?: string;
  state: "held" | "fired";
  firedAt: string | null;
  remindAt: string | null;
  /** Present when the group is fired, dishes are left to serve and every kitchen item left to serve
   *  is ready (recorded ready, or made here); or when at least one kitchen item the waiter asked for
   *  is left to serve and every such item is ready. */
  ready?: true;
  lineIds: string[];
  courseIds: string[];
  summary: string;
}
/** The party's groups in sequence, removed ones left out, with the party's revision. */
export async function listOrderGroups(
  tx: Transaction,
  partyId: string,
): Promise<{ revision: number; groups: OrderGroup[] }> {
  return { revision: await currentRevision(tx, partyId), groups: await readGroups(tx, partyId) };
}
/** The party's groups in sequence, removed ones left out; only those named, when `only` is given. */
export async function readGroups(
  tx: Transaction,
  partyId: string,
  only?: readonly string[],
  courses: "all" | "active" = "all",
): Promise<OrderGroup[]> {
  const numberLabels = await readGroupNumberLabels(tx, [partyId]);
  const scope = only === undefined ? [] : [inArray(orderGroups.id, [...only])];
  const groups = await tx
    .select({
      id: orderGroups.id,
      position: orderGroups.position,
      displayNumber: orderGroups.displayNumber,
      numberPartyId: orderGroups.numberPartyId,
      state: orderGroups.state,
      firedAt: orderGroups.firedAt,
      remindAt: orderGroups.remindAt,
    })
    .from(orderGroups)
    .where(and(eq(orderGroups.partyId, partyId), ne(orderGroups.state, "removed"), ...scope))
    .orderBy(asc(orderGroups.position), asc(orderGroups.createdAt), asc(orderGroups.id));
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      groupId: workingOrderLines.groupId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      ...staffUnitColumns,
      quantity: workingOrderLines.quantity,
      servedQuantity: workingOrderLines.servedQuantity,
      courseId: workingOrderLines.courseId,
    })
    .from(workingOrderLines)
    .innerJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        eq(orderGroups.partyId, partyId),
        isNull(sql`+${workingOrderLines.parentLineId}`),
        onShownBill(),
        ...scope,
      ),
    )
    .orderBy(asc(workingOrders.orderNumber), asc(workingOrderLines.lineNo));
  const remaining = leftToServe();
  const ready = or(eq(ticketItems.madeHere, true), eq(ticketItems.state, "ready"));
  const kitchen = await tx
    .select({
      groupId: workingOrderLines.groupId,
      remaining: sql<number>`count(*) filter (where ${initiatedItem()} and ${remaining})`,
      ready: sql<number>`count(*) filter (where ${initiatedItem()} and ${remaining} and ${ready})`,
      notReady: sql<number>`count(*) filter (where ${remaining} and not ${ready})`,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(and(eq(orderGroups.partyId, partyId), onShownBill(), ...scope))
    .groupBy(workingOrderLines.groupId);
  const readyGroups = new Set(
    kitchen
      .filter((row) => row.remaining > 0 && row.ready === row.remaining)
      .map((row) => row.groupId!),
  );
  const kitchenWaiting = new Set(
    kitchen.filter((row) => row.notReady > 0).map((row) => row.groupId!),
  );
  const linesByGroup = new Map<string, typeof lines>();
  const cancellations = await readLineCancellations(
    tx,
    lines.map((line) => line.id),
  );
  for (const line of lines) {
    const own = linesByGroup.get(line.groupId!) ?? [];
    own.push(line);
    linesByGroup.set(line.groupId!, own);
  }
  return groups.map((group) => {
    const own = linesByGroup.get(group.id) ?? [];
    const quantities = own.map((line) => ({
      line,
      ...serviceQuantities(line.quantity, line.servedQuantity, cancellations.get(line.id) ?? 0),
    }));
    const active = quantities
      .filter(({ active }) => active > 0)
      .map(({ line, active }) => ({ ...line, quantity: active }));
    const isReady =
      readyGroups.has(group.id) ||
      (group.state === "fired" &&
        !kitchenWaiting.has(group.id) &&
        quantities.some(({ remaining }) => remaining > 0));
    const counts = new Map<
      string,
      { name: string; unit: string; hardwareUnit?: HardwareUnit; quantity: number }
    >();
    for (const line of active) {
      const name = staffPresentationName(line);
      const { unitName, hardwareUnit } = staffDishUnit(line) ?? {};
      const unit = Object.values(unitName ?? {})[0] ?? "";
      const key = JSON.stringify([name, unit, hardwareUnit]);
      const quantity = (counts.get(key)?.quantity ?? 0) + line.quantity;
      counts.set(key, { name, unit, hardwareUnit, quantity });
    }
    return {
      ...group,
      ...groupNumberIdentity(group),
      ...(numberLabels.has(group.id) ? { numberPartyLabel: numberLabels.get(group.id)! } : {}),
      state: group.state as "held" | "fired",
      ...(isReady ? { ready: true as const } : {}),
      lineIds: active.map((line) => line.id),
      courseIds: [
        ...new Set(
          (courses === "active" ? active : own).flatMap((line) =>
            line.courseId === null ? [] : [line.courseId],
          ),
        ),
      ],
      summary: groupSummaryText(
        [...counts.values()].map((row) => ({
          ...row,
          quantity: thousandthsToDecimal(row.quantity),
        })),
      ),
    };
  });
}
/** The group waiting to be released, and when staff are reminded to release it (D11). */
export interface ReleaseReminder {
  groupId: string;
  courseName?: string;
  /** Null while earlier active dishes remain unserved, or when no completion dates it. */
  dueAt: string | null;
}
interface ReleaseReminderRead extends ReleaseReminder {
  naturalDueAt?: string;
}
interface ReminderTiming {
  warnMinutes: number | null;
  courseName?: string;
}

/** `servedAt` carries the effective completion time, including charged cancellation. */
export function releaseReminder(
  groups: readonly Pick<OrderGroup, "id" | "state" | "remindAt">[],
  lines: readonly {
    groupId: string | null;
    servedAt: string | null;
    fullyCancelled?: true;
    anyTime?: boolean;
  }[],
  timingFor: (groupId: string) => ReminderTiming,
  includeNaturalDue = false,
): ReleaseReminderRead | null {
  const waiting = groups.findIndex((group) => {
    if (group.state !== "held" || timingFor(group.id).warnMinutes === null) return false;
    const own = lines.filter((line) => line.groupId === group.id);
    return own.length === 0 || own.some((line) => line.fullyCancelled !== true);
  });
  if (waiting === -1) return null;
  const { id: groupId, remindAt } = groups[waiting]!;
  const { warnMinutes, courseName } = timingFor(groupId);
  const undated: ReleaseReminder = {
    groupId,
    ...(courseName === undefined ? {} : { courseName }),
    dueAt: null,
  };
  const ahead = new Set(groups.slice(0, waiting).map((group) => group.id));
  let latest: number | null = null;
  for (const line of lines) {
    if (line.anyTime || line.groupId === null || !ahead.has(line.groupId)) continue;
    if (line.servedAt === null) return undated;
    latest = Math.max(latest ?? Number.NEGATIVE_INFINITY, Date.parse(line.servedAt));
  }
  if (latest === null) return undated;
  const naturalDueAt = new Date(latest + warnMinutes! * 60_000).toISOString();
  return {
    ...undated,
    ...(includeNaturalDue ? { naturalDueAt } : {}),
    dueAt: remindAt === null ? naturalDueAt : latestTime([naturalDueAt, remindAt])!,
  };
}

function readCourseReminderTiming(tx: Transaction) {
  return tx
    .select({
      id: kitchenCourses.id,
      displayOrder: kitchenCourses.displayOrder,
      warnMinutes: kitchenCourses.warnMinutes,
      fireAnyTime: kitchenCourses.fireAnyTime,
      courseName: kitchenCourses.name,
    })
    .from(kitchenCourses);
}

function groupReminderTiming(
  lines: readonly { groupId: string | null; courseId: string | null }[],
  courses: Awaited<ReturnType<typeof readCourseReminderTiming>>,
): (groupId: string) => ReminderTiming {
  const ordered = [...courses].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.id.localeCompare(b.id),
  );
  return (groupId) => {
    const ids = new Set(
      lines.filter((line) => line.groupId === groupId).map((line) => line.courseId),
    );
    const course = ordered.find((course) => ids.has(course.id));
    return course ?? { warnMinutes: 10 };
  };
}
/**
 * Each open party’s release reminder, keyed by party. The held group’s earliest course sets its delay.
 * A party that is not open can no longer fire or snooze a
 * group. A line on an abandoned bill is left out, as {@link readCurrentOrders} leaves it out.
 */
export async function readReleaseReminders(
  tx: Transaction,
  partyIds: readonly string[],
  { includeNaturalDue }: { includeNaturalDue?: boolean } = {},
): Promise<Map<string, ReleaseReminderRead | null>> {
  const reminders = new Map<string, ReleaseReminderRead | null>(partyIds.map((id) => [id, null]));
  if (partyIds.length === 0) return reminders;
  const groups = await tx
    .select({
      id: orderGroups.id,
      partyId: orderGroups.partyId,
      state: orderGroups.state,
      remindAt: orderGroups.remindAt,
    })
    .from(orderGroups)
    .innerJoin(parties, eq(parties.id, orderGroups.partyId))
    .where(
      and(
        inArray(orderGroups.partyId, [...partyIds]),
        ne(orderGroups.state, "removed"),
        eq(parties.state, "open"),
      ),
    )
    .orderBy(asc(orderGroups.position), asc(orderGroups.createdAt), asc(orderGroups.id));
  if (groups.length === 0) return reminders;
  const courses = await readCourseReminderTiming(tx);
  const anyTime = new Set(
    courses.filter((course) => course.fireAnyTime).map((course) => course.id),
  );
  const lines = await tx
    .select({
      groupId: workingOrderLines.groupId,
      courseId: workingOrderLines.courseId,
      quantity: workingOrderLines.quantity,
      countAsPortions: workingOrderLines.countAsPortions,
      servedQuantity: workingOrderLines.servedQuantity,
      servedAt: workingOrderLines.servedAt,
      cancelledQuantity: sql<number>`coalesce(${lineServiceCancellations.quantity}, 0)`,
      cancelledAt: lineServiceCancellations.cancelledAt,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(
      and(
        inArray(
          workingOrderLines.groupId,
          groups.map((group) => group.id),
        ),
        isNull(sql`+${workingOrderLines.parentLineId}`),
        onShownBill(),
      ),
    );
  const timingFor = groupReminderTiming(
    lines.filter((line) => line.cancelledQuantity < line.quantity),
    courses,
  );
  for (const partyId of new Set(groups.map((group) => group.partyId))) {
    const active = new Set(lines.map((line) => line.groupId));
    const own = groups.filter((group) => group.partyId === partyId && active.has(group.id));
    const ids = new Set(own.map((group) => group.id));
    const partyLines = lines.filter((line) => ids.has(line.groupId!));
    const reminder = releaseReminder(
      own.map((group) => ({ ...group, state: group.state as "held" | "fired" })),
      partyLines.map((line) => ({
        groupId: line.groupId,
        servedAt: serviceCompletedAt(line),
        anyTime: line.courseId === null || anyTime.has(line.courseId),
        ...(line.cancelledQuantity >= line.quantity ? { fullyCancelled: true as const } : {}),
      })),
      timingFor,
      includeNaturalDue,
    );
    reminders.set(partyId, reminder);
  }
  return reminders;
}
/**
 * How many dishes each of these open parties holds in its own held groups, as the `held` signal
 * counts them, keyed by party; a party holding none is absent. The lines are filtered as
 * {@link readReleaseReminders} filters them, so a party with a reminder always has a count.
 */
export async function readHeldCounts(
  tx: Transaction,
  partyIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (partyIds.length === 0) return counts;
  const lines = await tx
    .select({
      partyId: orderGroups.partyId,
      quantity: workingOrderLines.quantity,
      countAsPortions: workingOrderLines.countAsPortions,
      cancelledQuantity: sql<number>`coalesce(${lineServiceCancellations.quantity}, 0)`,
    })
    .from(workingOrderLines)
    .innerJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .innerJoin(parties, eq(parties.id, orderGroups.partyId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .where(
      and(
        inArray(orderGroups.partyId, [...partyIds]),
        eq(orderGroups.state, "held"),
        eq(parties.state, "open"),
        isNull(sql`+${workingOrderLines.parentLineId}`),
        onShownBill(),
      ),
    );
  for (const line of lines) {
    const count = heldDishPortions(line);
    if (count > 0) counts.set(line.partyId, (counts.get(line.partyId) ?? 0) + count);
  }
  return counts;
}

function heldDishPortions(line: {
  quantity: number;
  cancelledQuantity: number;
  countAsPortions: boolean;
}): number {
  const { active } = serviceQuantities(line.quantity, 0, line.cancelledQuantity);
  if (active <= 0) return 0;
  return !line.countAsPortions || active % 1000 !== 0 ? 1 : active / 1000;
}

/** What the kitchen has recorded for a dish row: nothing is inferred, so a station that never
 * records progress leaves `queued` with its fired time. */
export interface CurrentOrderKitchen {
  state: TicketState;
  stationId: string;
  movable: boolean;
  phase: KitchenPhase;
  requestedAt: string | null;
  firedAt: string | null;
}
/** An extra picked with a dish; it is served with its dish, never on its own. */
export type CurrentOrderExtra = {
  lineId: string;
  /** The staff name. */
  name: string;
  quantity: string;
  netAmount: string;
  unitPriceGross: string;
  priceQuantity: string;
  /** Present only while its dish is cancelled in whole or part and the line stays stored on the bill. */
  cancelledQuantity?: string;
} & ({ perDish: number } | ({ amount: string } & StaffUnit));
/** A dish line of the party, on whichever of its bills, a paid one included. */
export interface CurrentOrderRow extends Partial<StaffUnit> {
  takenBy?: string;
  online?: true;
  billStatus: (typeof workingOrders.$inferSelect)["status"];
  /** Stored dish and extras total, after adjustments. */
  netAmount: string;
  /** All kitchen components must be ready; no kitchen work leaves this null. */
  readyAt: string | null;
  /** The earliest initiation of its kitchen components once every one is initiated, else null;
   *  `firedAt` for a dish with no kitchen work. */
  requestedAt: string | null;
  firedAt: string | null;
  /** First-send time, independent of whether Serve is currently available. */
  sentAt?: string;
  nutrition?: LineNutrition;
  lineId: string;
  workingOrderId: string;
  lineNo: number;
  courseId: string | null;
  /** The staff name, the variant's on a variant line. */
  name: string;
  quantity: string;
  /** Part of `quantity` that is cancelled while its line stays stored on the bill, charged or not. */
  cancelledQuantity?: string;
  /** Decimal places the line's unit takes, so a part can be served. */
  unitPrecision: number | null;
  countsWholePortions?: boolean;
  servedQuantity: string;
  servedAt: string | null;
  /** Whether Serve is offered: the waiter has asked for the dish ({@link serviceRequested}) and
   *  none of its extras is held. */
  released: boolean;
  /** Null for a dish with no kitchen item, such as one needing no preparation. */
  kitchen: CurrentOrderKitchen | null;
  note: string | null;
  extras: CurrentOrderExtra[];
}

export interface CurrentOrderGroup {
  id: string;
  position: number;
  displayNumber: number;
  numberPartyId: string;
  numberPartyLabel?: string;
  state: "held" | "fired";
  firedAt: string | null;
  /** A snooze's time, until it is cleared or the group fires, empties or moves in a reorder. */
  remindAt: string | null;
  /** A fired group's firing; a held group's holding. */
  sentAt: string;
  /** The name of the person or device recorded as the sender, if one was recorded. */
  sentBy: string | null;
  rows: CurrentOrderRow[];
}
/** What the party has ordered and what is known of it (spec §4 Current orders). */
export interface CurrentOrders {
  revision: number;
  hasGroups: boolean;
  nextDisplayNumber: number;
  retainedCourses: ReturnType<typeof courseForTill>[];
  reminder: ReleaseReminder | null;
  /** In sequence, removed ones left out. */
  groups: CurrentOrderGroup[];
  /** Dish lines in no group, such as a round sent straight to a bill. */
  ungrouped: CurrentOrderRow[];
}
/** Recorded debts retain their financial history but no longer take part in table service. */
export function onShownBill(): SQL {
  return and(
    ne(workingOrders.status, "abandoned"),
    sql`not exists (select 1 from ${unpaidDepartures}
      where ${unpaidDepartures.workingOrderId} = ${workingOrders.id}
        and ${standingDeparture(unpaidDepartures)})`,
  )!;
}
/**
 * The party's Current orders: its groups in sequence with their dish rows, and the rows in no
 * group, across every bill of the party and of every party merged into it, paid ones included; rows
 * bill by bill in the order the bills were opened. Recorded debts and abandoned bills are left out. A row whose group belongs to another party's sequence (on a party
 * merged away, whose groups moved on) is shown there, not here. Refused `party.not_open` for an
 * unknown party.
 */
export async function readCurrentOrders(tx: Transaction, partyId: string): Promise<CurrentOrders> {
  return (await readCurrentOrdersWithState(tx, partyId)).orders;
}

export async function readCurrentOrdersWithState(tx: Transaction, partyId: string) {
  const [party] = await tx
    .select({ revision: parties.revision, state: parties.state })
    .from(parties)
    .where(eq(parties.id, partyId));
  if (party === undefined) throw new AppError("party.not_open", { partyId });
  const family = await partyFamily(tx, partyId);
  const nextDisplayNumber = await nextGroupNumber(tx, partyId);
  const numberLabels = await readGroupNumberLabels(tx, [partyId]);
  const groups = await tx
    .select({
      id: orderGroups.id,
      position: orderGroups.position,
      displayNumber: orderGroups.displayNumber,
      numberPartyId: orderGroups.numberPartyId,
      state: orderGroups.state,
      firedAt: orderGroups.firedAt,
      remindAt: orderGroups.remindAt,
      createdAt: orderGroups.createdAt,
      sentBy: sql<string | null>`coalesce(${persons.displayName}, ${devices.label})`,
    })
    .from(orderGroups)
    .leftJoin(
      persons,
      eq(
        persons.id,
        sql`case when ${orderGroups.state} = 'fired' then ${orderGroups.firedBy} else ${orderGroups.submittedBy} end`,
      ),
    )
    .leftJoin(
      devices,
      and(eq(orderGroups.state, "fired"), eq(devices.id, orderGroups.firedByDeviceId)),
    )
    .where(eq(orderGroups.partyId, partyId))
    .orderBy(asc(orderGroups.position), asc(orderGroups.createdAt), asc(orderGroups.id));
  const shown: CurrentOrderGroup[] = groups
    .filter((group) => group.state !== "removed")
    .map(({ createdAt, ...group }) => ({
      ...group,
      ...groupNumberIdentity(group),
      ...(numberLabels.has(group.id) ? { numberPartyLabel: numberLabels.get(group.id)! } : {}),
      state: group.state as "held" | "fired",
      // `order_groups_fired_at_ck` requires `fired_at` exactly when the group is fired.
      sentAt: group.state === "fired" ? group.firedAt! : createdAt,
      rows: [],
    }));
  const { ungrouped, dishes, retainedCourses } = await readDishes(tx, shown, { family });
  const timingFor = groupReminderTiming(
    dishes.filter((dish) => dish.fullyCancelled !== true),
    await readCourseReminderTiming(tx),
  );
  const orders: CurrentOrders = {
    revision: party.revision,
    hasGroups: nextDisplayNumber > 1,
    nextDisplayNumber,
    retainedCourses: [...retainedCourses.values()].sort(
      (a, b) => a.displayOrder - b.displayOrder || a.id.localeCompare(b.id),
    ),
    reminder: releaseReminder(
      shown.filter((group) => group.rows.length > 0),
      dishes,
      party.state === "open" ? timingFor : () => ({ warnMinutes: null }),
    ),
    groups: shown,
    ungrouped,
  };
  return { orders, state: party.state };
}

/** A single bill includes each set menu's own row, which carries its price. */
export async function readBillDishes(tx: Transaction, billId: string) {
  return (await readDishes(tx, [], { billId })).ungrouped;
}

async function readDishes(
  tx: Transaction,
  shown: CurrentOrderGroup[],
  scope: { family: string[] } | { billId: string },
) {
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      workingOrderId: workingOrderLines.workingOrderId,
      billStatus: workingOrders.status,
      takenBy: persons.displayName,
      online: sql<number>`${workingOrderLines.phoneId} is not null`,
      lineTotal: workingOrderLines.lineTotal,
      unitPriceGross: workingOrderLines.unitPriceGross,
      priceQuantity: workingOrderLines.priceQuantity,
      lineNo: workingOrderLines.lineNo,
      courseId: workingOrderLines.courseId,
      course: {
        id: kitchenCourses.id,
        name: kitchenCourses.name,
        displayOrder: kitchenCourses.displayOrder,
        fireAnyTime: kitchenCourses.fireAnyTime,
      },
      parentLineId: workingOrderLines.parentLineId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      quantity: workingOrderLines.quantity,
      unitPrecision: workingOrderLines.unitPrecision,
      ...staffUnitColumns,
      servedQuantity: workingOrderLines.servedQuantity,
      servedAt: workingOrderLines.servedAt,
      cancelledQuantity: sql<number>`coalesce(${lineServiceCancellations.quantity}, 0)`,
      cancelledAt: lineServiceCancellations.cancelledAt,
      sentAt: workingOrderLines.sentAt,
      note: workingOrderLines.note,
      groupId: workingOrderLines.groupId,
      groupState: orderGroups.state,
      ticketItemId: ticketItems.id,
      ticketState: ticketItems.state,
      ticketFiredAt: ticketItems.firedAt,
      ticketRequestedAt: ticketItems.requestedAt,
      ticketReadyAt: ticketItems.readyAt,
      ticketMadeHere: ticketItems.madeHere,
      stationId: ticketItems.stationId,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
    .leftJoin(persons, eq(persons.id, workingOrderLines.creditedTo))
    .leftJoin(kitchenCourses, eq(kitchenCourses.id, workingOrderLines.courseId))
    .leftJoin(lineServiceCancellations, eq(lineServiceCancellations.lineId, workingOrderLines.id))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      "family" in scope
        ? and(inArray(workingOrders.partyId, scope.family), onShownBill(), notSetMenuLine())
        : eq(workingOrders.id, scope.billId),
    )
    .orderBy(
      asc(workingOrders.openedAt),
      asc(workingOrders.orderNumber),
      asc(workingOrders.id),
      asc(workingOrderLines.lineNo),
    );
  const nutrition = await readDisplayLineNutrition(tx, lines);
  const units = await readStaffDishUnits(tx, lines);
  const cancellations = await readLineCancellations(
    tx,
    lines.map((line) => line.id),
  );
  const heldExtras = dishesWithHeldExtra(lines);
  const families = new Map<string, (typeof lines)[number][]>();
  for (const line of lines) {
    const parentId = line.parentLineId ?? line.id;
    const familyLines = families.get(parentId) ?? [];
    familyLines.push(line);
    families.set(parentId, familyLines);
  }
  const byId = new Map(shown.map((group) => [group.id, group]));
  const ungrouped: CurrentOrderRow[] = [];
  const dishes: {
    groupId: string | null;
    courseId: string | null;
    servedAt: string | null;
    anyTime: boolean;
    fullyCancelled?: true;
  }[] = [];
  const defaults = await readCourseFireNowZones(tx);
  const retainedCourses = new Map<string, CurrentOrders["retainedCourses"][number]>();
  for (const line of lines) {
    if (line.parentLineId !== null) continue;
    if (line.course !== null)
      retainedCourses.set(line.course.id, courseForTill(line.course, defaults));
    const groupId = "family" in scope ? line.groupId : null;
    const group = groupId === null ? undefined : byId.get(groupId);
    if (groupId !== null && group === undefined) continue;
    dishes.push({
      groupId: line.groupId,
      courseId: line.courseId,
      servedAt: serviceCompletedAt(line),
      anyTime: line.courseId === null || line.course?.fireAnyTime === true,
      ...(line.cancelledQuantity >= line.quantity ? { fullyCancelled: true as const } : {}),
    });
    const familyLines = families.get(line.id)!;
    const kitchenItems = familyLines.filter((component) => component.ticketItemId !== null);
    const allFired = kitchenItems.every((component) => component.ticketFiredAt !== null);
    const firedTimes = kitchenItems.flatMap((component) =>
      component.ticketFiredAt === null ? [] : [component.ticketFiredAt],
    );
    const firedAt = allFired && isReleased(line) ? (earliestTime(firedTimes) ?? line.sentAt) : null;
    const initiatedTimes = kitchenItems.map((component) =>
      initiatedAt({ requestedAt: component.ticketRequestedAt, firedAt: component.ticketFiredAt }),
    );
    const requestedAt =
      kitchenItems.length === 0
        ? firedAt
        : initiatedTimes.every((time): time is string => time !== null)
          ? earliestTime(initiatedTimes)!
          : null;
    const readyTimes = kitchenItems.flatMap((component) =>
      component.ticketState === "ready" && component.ticketReadyAt !== null
        ? [component.ticketReadyAt]
        : [],
    );
    const quantity = thousandthsToDecimal(line.quantity);
    const extras = familyLines.flatMap((extra): CurrentOrderExtra[] => {
      if (extra.parentLineId === null) return [];
      const extraQuantity = thousandthsToDecimal(extra.quantity);
      const cancelled = cancellations.get(extra.id) ?? 0;
      return [
        {
          lineId: extra.id,
          name: staffPresentationName(extra),
          quantity: extraQuantity,
          ...(!units.has(extra.id)
            ? { perDish: perDishOptionQuantity(extraQuantity, quantity) }
            : {
                amount: divideDecimal(extraQuantity, quantity, QUANTITY_SCALE),
                ...units.get(extra.id)!,
              }),
          netAmount: centsToDecimal(extra.lineTotal),
          unitPriceGross: centsToDecimal(extra.unitPriceGross),
          priceQuantity: thousandthsToDecimal(extra.priceQuantity),
          ...(cancelled > 0 ? { cancelledQuantity: thousandthsToDecimal(cancelled) } : {}),
        },
      ];
    });
    const row: CurrentOrderRow = {
      ...(line.online ? { online: true as const } : line.takenBy && { takenBy: line.takenBy }),
      billStatus: line.billStatus,
      netAmount: toScale(
        sumDecimals(familyLines.map((component) => centsToDecimal(component.lineTotal))),
        MONEY_SCALE,
      ),
      firedAt,
      requestedAt,
      readyAt:
        kitchenItems.length > 0 && allFired && readyTimes.length === kitchenItems.length
          ? latestTime(readyTimes)!
          : null,
      lineId: line.id,
      ...(line.sentAt === null ? {} : { sentAt: line.sentAt }),
      ...(nutrition.has(line.id) ? { nutrition: nutrition.get(line.id)! } : {}),
      workingOrderId: line.workingOrderId,
      lineNo: line.lineNo,
      courseId: line.courseId,
      name: staffPresentationName({ name: line.name, variantName: line.variantName }),
      quantity,
      ...(line.cancelledQuantity > 0
        ? { cancelledQuantity: thousandthsToDecimal(line.cancelledQuantity) }
        : {}),
      unitPrecision: line.unitPrecision,
      countsWholePortions: line.countAsPortions,
      ...units.get(line.id),
      servedQuantity: thousandthsToDecimal(line.servedQuantity),
      servedAt: line.servedAt,
      released: dishReleased(line, heldExtras.has(line.id)),
      kitchen:
        line.ticketState === null
          ? null
          : {
              state: line.ticketState,
              phase: kitchenPhase({
                requestedAt: line.ticketRequestedAt,
                firedAt: line.ticketFiredAt,
                state: line.ticketState,
              }),
              requestedAt: line.ticketRequestedAt,
              firedAt: line.ticketFiredAt,
              stationId: line.stationId!,
              movable: stillMovable(
                { state: line.ticketState, madeHere: line.ticketMadeHere! },
                line,
              ),
            },
      note: line.note,
      extras,
    };
    (group?.rows ?? ungrouped).push(row);
  }
  return { ungrouped, dishes, retainedCourses };
}
