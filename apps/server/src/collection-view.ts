import { readLineCancellations } from "./line-service-state.js";
import { guestHistory } from "./guest-order-money.js";
import { readBillBalance } from "./bill-balance.js";
import type { CancelledPart } from "./order-portions.js";
import { addressLines } from "./venue-address.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  orderEvents,
  kitchenCourses,
  billPayments,
  collectionSchedule,
  readVenueSettings,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  readRecordedDocuments,
  staffPresentationName,
  staffOptionSnapshotLabels,
} from "@waitron/menu";
import {
  centsToDecimal,
  decimal,
  formatNameWithQuantity,
  multiplyDecimal,
  newCustomerText,
  optionAnswersKey,
  resolveSnapshotText,
  resolveContentText,
  preparationFinished,
} from "@waitron/shared";

import { paidOnOldBox } from "./copied-bill-mark.js";
import { readOrderProgress } from "./order-state-counts.js";
import { collectionRefundsOwed } from "./closed-bill-money.js";
import { collectionDepartments, readCollectionTimes } from "@waitron/venue-service";
import { collectionClosed } from "./collection-send.js";
import { changeBasket, guestCancellationCandidate } from "./collection-cancel.js";
import { payByOf } from "./collection-key.js";
import { guestLineNames, readGuestLanguage } from "./guest-line-names.js";
import { VENUE_SERVICE } from "./modules.js";
import { expiredOrder } from "./online-payment-result.js";
import { pricedDishUnit, type StaffUnit } from "./staff-unit-names.js";
import { storedOrderTotal, type TabLine } from "./stored-order-lines.js";

type Line = typeof workingOrderLines.$inferSelect;
interface Choice {
  name: string;
  quantity: string;
  unit: Partial<StaffUnit>;
}
interface Dish {
  name: string;
  choices: Choice[];
  quantity: number;
  unit: Partial<StaffUnit>;
  cents: number;
}

export async function collectionContact(tx: Transaction, orderId: string) {
  const [order] = await tx
    .select({ departmentId: workingOrders.departmentId })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  const receipt =
    order?.departmentId &&
    (await VENUE_SERVICE.readRetainedDepartmentReceipt(
      tx,
      { receiptLanguages: [] },
      order.departmentId,
    ));
  return { phone: (receipt && receipt.phone) || null };
}

/** What the guest sees of an order: no name or email, as its link can be passed on. */
export async function collectionOrderView<Payment>(
  tx: Transaction,
  orderId: string,
  { now, payment, language }: { now: Date; payment: Payment | null; language: string | undefined },
) {
  const [row] = await tx
    .select({
      paidOnOldBox,
      departmentId: workingOrders.departmentId,
      number: workingOrders.orderNumber,
      collectedAt: workingOrders.collectedAt,
      status: workingOrders.status,
      beforeRestore: workingOrders.beforeRestore,
      trustedOpenedAt: workingOrders.trustedOpenedAt,
      readyAt: collectionSchedule.wantedAt,
      language: collectionSchedule.language,
      cancelledAt: collectionSchedule.cancelledAt,
      expired: sql<number>`${expiredOrder(tx, now)}`,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .where(eq(workingOrders.id, orderId));
  const order = row!;
  const received = await tx
    .select({ applied: billPayments.applied })
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, orderId), eq(billPayments.state, "received")));
  const payBy = payByOf(order);
  const total = await storedOrderTotal(tx, orderId);
  const paid = received.length || order.paidOnOldBox;
  const state = order.cancelledAt
    ? "cancelled"
    : paid
      ? "received"
      : order.status === "abandoned" && !(payBy && Date.parse(payBy) <= now.getTime())
        ? "cancelled"
        : order.expired || order.status === "abandoned"
          ? "expired"
          : "waiting_for_payment";
  const [owing] = order.cancelledAt ? collectionRefundsOwed(tx, orderId) : [];
  const refundDeclined = owing?.returned === null ? await collectionContact(tx, orderId) : null;
  const { doc } = await readVenueSettings(tx);
  const guest = await readGuestLanguage(tx, language);
  const cancelledDishes = await guestCancelledDishes(tx, orderId, guest);
  const money = received.length
    ? await guestHistory(
        tx,
        await readBillBalance(tx, orderId, { now, showTimeZone: true }),
        "collection",
      )
    : undefined;
  if (money && state === "cancelled") delete money.history.reduction;
  const candidate =
    state === "received" ? await guestCancellationCandidate(tx, orderId, now) : null;
  const basket = candidate && (await changeBasket(tx, orderId, candidate));
  const open =
    basket &&
    !collectionClosed(
      await readCollectionTimes(tx, now, { live: false, departmentId: candidate!.departmentId }),
    );
  const counters = await collectionDepartments(tx);
  let departmentName;
  if (
    order.departmentId &&
    counters.some((counter) => counter.departmentId !== order.departmentId)
  ) {
    const [saved] = await tx
      .select({ name: workingOrderLines.departmentName })
      .from(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.workingOrderId, orderId),
          eq(workingOrderLines.offerDepartmentId, order.departmentId),
        ),
      )
      .orderBy(workingOrderLines.lineNo)
      .limit(1);
    departmentName =
      saved?.name ??
      counters.find((counter) => counter.departmentId === order.departmentId)?.departmentName;
  }
  return {
    ...(departmentName && { departmentName }),
    version: 1,
    departmentId: order.departmentId,
    at: now.toISOString(),
    number: paid ? order.number : null,
    state,
    readyAt: order.readyAt,
    language: order.language,
    ...(state === "received"
      ? {
          progress: order.collectedAt
            ? "collected"
            : await kitchenProgress(tx, orderId, order.readyAt, now),
        }
      : {}),
    ...(cancelledDishes.length ? { cancelledDishes } : {}),
    dishes: (await readDishes(tx, orderId, guest, money?.credits, cancelledDishes.length > 0)).map(
      ({ name, choices, quantity, cents, unit }) => ({
        name,
        choices: choices.map(choiceText),
        quantity,
        ...(unit.unitName && {
          unit: resolveSnapshotText(unit.unitName, guest.locale, guest.fallback),
          hardwareUnit: unit.hardwareUnit,
        }),
        price: centsToDecimal(cents),
      }),
    ),
    total,
    ...(money && { history: money.history }),
    paid: order.paidOnOldBox
      ? total
      : centsToDecimal(received.reduce((sum, { applied }) => sum + applied, 0)),
    payBy: state === "waiting_for_payment" ? payBy : null,
    cancelUntil: candidate?.prepareAt ?? null,
    ...(open ? { basket } : {}),
    refundDeclined,
    ...(order.cancelledAt
      ? await confirmedRefunds(tx, orderId, owing)
      : { refunded: null, refundedCash: null }),
    payment,
    venue: { name: doc.name, address: addressLines(doc).join(", ") || null },
  };
}

/** What went back. While a refund is on its way it says nothing, or the guest would take an earlier
 * amount for all of it. Once the cancellation's own refund has failed (`owing`), what went back
 * stays. */
async function confirmedRefunds(
  tx: Transaction,
  orderId: string,
  owing: { returned: number | null } | undefined,
) {
  const row = await tx.get<{ card: number | null; cash: number | null; pending: number }>(sql`
    select sum(r.applied_amount + r.tip_amount) filter (where r.provider = 'sumup' and r.state = 'completed') as card,
      sum(r.applied_amount + r.tip_amount) filter (where r.method in ('cash', 'outside_waitron') and r.state = 'completed') as cash,
      count(*) filter (where r.state = 'pending') as pending
    from sales s join tenders t on t.sale_id = s.id
    join refunds r on r.tender_id = t.id and r.sale_id = s.id
    where s.working_order_id = ${orderId} and s.corrects_sale_id is null`);
  if (row?.pending && owing === undefined) return { refunded: null, refundedCash: null };
  const returned = owing?.returned ?? null;
  const card = returned === null ? row?.card : (row?.card ?? 0) + returned;
  return {
    refunded: card == null ? null : centsToDecimal(card),
    refundedCash: row?.cash == null ? null : centsToDecimal(row.cash),
  };
}

async function kitchenProgress(tx: Transaction, orderId: string, wantedAt: string, now: Date) {
  const { counts, started } = (await readOrderProgress(tx, [orderId])).get(orderId)!;
  if (preparationFinished(counts, { started, wantedAt, now: now.getTime() })) return "ready";
  return started ? "preparing" : "received";
}

const choiceText = ({ name, quantity }: Choice) => formatNameWithQuantity(quantity, name);

export async function collectionPreview(tx: Transaction, orderId: string) {
  const dishes = await readDishes(tx, orderId, "staff");
  return dishes.map((dish) => {
    const quantity = String(dish.quantity);
    return {
      name: dish.name,
      quantity,
      ...dish.unit,
      note: null,
      // The till divides an extra's amount by its dish's.
      extras: dish.choices.map((choice) =>
        choice.unit.unitName
          ? {
              name: choice.name,
              quantity: multiplyDecimal(decimal(choice.quantity), decimal(quantity)),
              ...choice.unit,
            }
          : { name: choiceText(choice), quantity },
      ),
    };
  });
}

type LineNames<T = Line> = (
  line: T,
  extras: readonly T[],
) => { name: string; options: string[]; extras: string[] };

const staffLineNames: LineNames = (line, extras) => ({
  name: staffPresentationName(line),
  options: staffOptionSnapshotLabels(line.optionSnapshots ?? []),
  extras: extras.map(staffPresentationName),
});

type GuestLanguage = Awaited<ReturnType<typeof readGuestLanguage>>;

async function guestNamesOf(
  tx: Transaction,
  lines: readonly CancelledPart[],
  guest: GuestLanguage,
): Promise<LineNames<CancelledPart>> {
  const documents = await readRecordedDocuments(
    tx,
    lines.flatMap((line) => line.menuVersionId ?? line.setMenuVersionId ?? []),
  );
  const offerOf = ({ menuItemId, menuVersionId }: CancelledPart) => {
    const { offers = {}, setMenus: sets = {} } = documents.get(menuVersionId ?? "") ?? {};
    return [{ offers }, ...Object.values(sets)].map((m) => m.offers[menuItemId!]).find(Boolean);
  };
  const savedNames = ({ descriptions, variantDescriptions, variantName }: CancelledPart) => {
    const [name, variant] = [descriptions, variantDescriptions ?? {}].map((names) =>
      resolveSnapshotText(names, guest.locale, guest.fallback),
    );
    const saved = { name: name!, variantName: variant || variantName };
    return { name: staffPresentationName(saved), saved };
  };
  return (line, extras) => {
    const held = { ...line, ...savedNames(line) };
    const names = guestLineNames(
      offerOf(line),
      held,
      extras.map((extra) => ({ ...extra, ...savedNames(extra), listId: extra.extraListId })),
      guest,
    );
    const set = documents.get(line.setMenuVersionId ?? "")?.setMenus?.[line.setMenuId!];
    return set
      ? {
          ...names,
          name: newCustomerText(set.terms.names, held.name, guest.locale, guest.languages),
        }
      : names;
  };
}

export async function guestCancelledDishes(
  tx: Transaction,
  orderId: string,
  guest: GuestLanguage,
  table?: { lines: TabLine[]; removed?: Awaited<ReturnType<typeof guestHistory>>["removed"] },
) {
  const events = await tx
    .select({ detail: orderEvents.detail })
    .from(orderEvents)
    .where(and(eq(orderEvents.fromOrderId, orderId), eq(orderEvents.kind, "dish.cancelled")))
    .orderBy(orderEvents.at);
  const removed = events.flatMap(({ detail }) => {
    if (!detail.guestDish || typeof detail.voidedQuantity !== "number") return [];
    const [dish, ...extras] = detail.guestDish as [CancelledPart, ...CancelledPart[]];
    return [{ dish, extras, quantity: detail.voidedQuantity / 1000 }];
  });
  if (table?.removed) removed.push(...table.removed.values());
  if (!removed.length) return [];
  const dishes = removed.map(({ dish }) => dish);
  const namesOf = await guestNamesOf(tx, dishes, guest);
  const ids = table ? dishes.flatMap((dish) => dish.courseId ?? []) : [];
  const courses = new Map<string, { courseName: string; displayOrder: number }>();
  const { locale, languages } = guest;
  if (ids.length) {
    for (const { id, name, customerNames, displayOrder } of await tx
      .select()
      .from(kitchenCourses)
      .where(inArray(kitchenCourses.id, [...new Set(ids)]))) {
      const courseName =
        resolveContentText(customerNames ?? {}, locale, languages.defaultLanguage) || name;
      courses.set(id, { courseName, displayOrder });
    }
  }
  return removed.map(({ dish, extras, quantity }) => {
    const names = namesOf(dish, extras);
    const unit = pricedDishUnit(dish);
    const { courseId, cohortId } = dish;
    const sibling =
      cohortId === null
        ? undefined
        : table?.lines.find((l) => l.portionGroup === cohortId && l.courseId === courseId);
    return {
      ...(table && {
        lineId: dish.parentLineId ?? sibling?.id ?? dish.id,
        courseId,
        ...courses.get(courseId ?? ""),
      }),
      name: names.name,
      choices: [
        ...names.options,
        ...names.extras.map((name, i) =>
          formatNameWithQuantity(String(extras[i]!.quantity / dish.quantity), name),
        ),
      ],
      quantity,
      ...(unit.unitName && {
        unit: resolveSnapshotText(unit.unitName, guest.locale, guest.fallback),
        hardwareUnit: unit.hardwareUnit,
      }),
      price: "0.00",
    };
  });
}

async function readDishes(
  tx: Transaction,
  orderId: string,
  reader: "staff" | GuestLanguage,
  credits?: ReadonlyMap<string, number>,
  hasRemovals = false,
) {
  const stored = await tx
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(workingOrderLines.lineNo);
  // A reopened bill keeps the filed line after its cancellation event has recorded the removal.
  const stopped = hasRemovals
    ? await readLineCancellations(
        tx,
        stored.map((line) => line.id),
      )
    : undefined;
  const lines = stopped
    ? stored.filter((line) => line.lineTotal !== 0 || stopped.get(line.id) !== line.quantity)
    : stored;
  const namesOf = reader === "staff" ? staffLineNames : await guestNamesOf(tx, lines, reader);
  const read = (line: Line): Dish => {
    const { id, quantity } = line;
    const extras = lines.filter((part) => part.parentLineId === id);
    const names = namesOf(line, extras);
    const dish: Dish = {
      name: names.name,
      choices: [
        ...names.options.map((name) => ({ name, quantity: "1", unit: {} })),
        ...extras.map((extra, i) => ({
          name: names.extras[i]!,
          quantity: String(extra.quantity / 1000),
          unit: pricedDishUnit(extra),
        })),
      ],
      quantity: quantity / 1000,
      unit: pricedDishUnit(line),
      cents:
        extras.reduce((sum, extra) => sum + extra.lineTotal, line.lineTotal) -
        (credits?.get(id) ?? 0),
    };
    for (const part of lines) {
      if (part.setMenuLineId !== id) continue;
      const { name, choices, cents, quantity, unit } = read(part);
      const label =
        reader === "staff" || quantity !== 1 || unit.unitName
          ? name
          : formatNameWithQuantity("1", name, "", true);
      dish.choices.push({ name: label, quantity: String(quantity), unit }, ...choices);
      dish.cents += cents;
    }
    return dish;
  };
  const keyOf = (line: Line): string => {
    const parts = lines.filter((p) => p.parentLineId === line.id || p.setMenuLineId === line.id);
    return JSON.stringify([
      line.productId ?? line.setMenuId,
      line.extraListId,
      optionAnswersKey(line.optionSnapshots),
      parts.map((part) => `${part.quantity} ${keyOf(part)}`).sort(),
    ]);
  };
  // Portions ordered together are stored apart.
  const dishes = new Map<string, Dish>();
  for (const line of lines) {
    if (line.parentLineId || line.setMenuLineId) continue;
    const dish = read(line);
    const key = dish.unit.unitName
      ? line.id
      : reader !== "staff"
        ? keyOf(line)
        : JSON.stringify([dish.name, dish.choices]);
    const same = dishes.get(key);
    if (same) {
      same.quantity += dish.quantity;
      same.cents += dish.cents;
    } else dishes.set(key, dish);
  }
  return [...dishes.values()];
}
