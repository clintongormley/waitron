import { effectiveTableOrdering } from "@waitron/venue-service";
import { guestCancelledDishes } from "./collection-view.js";
import { canPayPrintedBill, hasOriginalPrint } from "./guest-payment.js";
import { approvalTables } from "./guest-approval.js";
import { readGroups } from "./order-group-reads.js";
import { closesBefore } from "./bill-reopen-close.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { phonePayments } from "./online-payment.js";
import type { Database } from "@waitron/db";
import { groupBy } from "./group-by.js";
import { readPaymentsSettings } from "@waitron/payments";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { guestHistory } from "./guest-order-money.js";
import { readBillBalance } from "./bill-balance.js";
import { readGuestSplit } from "./guest-split.js";
import { memberTables } from "./parties.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  guestTableOrders,
  billPayments,
  kitchenCourses,
  workingOrders,
  needsMoving,
  tableInService,
  diningTables,
  parties,
  departments,
  floorZones,
  tableMerges,
  type Transaction,
} from "@waitron/db";
import type { FloorAnnotator } from "@waitron/module";
import {
  AppError,
  allowsChangeAfterSending,
  decimalToCents,
  stringToThousandths,
  centsToDecimal,
  formatNameWithQuantity,
  perDishExtraPicks,
  grossOf,
  sumDecimals,
  resolveContentText,
  resolveSnapshotText,
  newCustomerText,
} from "@waitron/shared";
import { readBillLines, type TabLine } from "./stored-order-lines.js";
import { guestLineNames, readGuestLanguage } from "./guest-line-names.js";
import { unitCode } from "./staff-unit-names.js";
import { readBillsSetMenus } from "./set-menu-bill.js";
import { SCREEN_DARK_MS, stationScreenSightings } from "./station-outputs-down.js";
import { asksNoNewAnswer } from "./modifier-selection.js";
import { offerModifiers } from "./working-order-pricing.js";
import { readLiveDocuments } from "@waitron/menu";
import { VENUE_SERVICE } from "./modules.js";
import { tableCondition } from "./working-order-table-state.js";

export async function currentGuestMenu(tx: Transaction, zoneId: string, at: Date) {
  const running = await VENUE_SERVICE.resolveZoneMainMenu(tx, zoneId, at);
  const current = running && (await readLiveDocuments(tx, [running])).get(running);
  const state = !current
    ? "outside_hours"
    : (await VENUE_SERVICE.closedZoneIdsAt(tx, at, [zoneId])).has(zoneId)
      ? "area_closed"
      : "open";
  return { running, current, state } as const;
}

export async function tableServiceHeader(
  tx: Transaction,
  visit: {
    tableId: string;
    partyId: string | null;
    bills: readonly unknown[];
    billId?: string;
    previousParty?: { id: string; ready: boolean; scannedAt: string } | undefined;
  },
  at: Date,
  hours: (zoneId: string) => Promise<"open" | "area_closed" | "outside_hours"> = async (zoneId) =>
    (await currentGuestMenu(tx, zoneId, at)).state,
  booking?: NonNullable<FloorAnnotator["seating"]>["read"],
  phonePayment = true,
) {
  const [row] = await tx
    .select({
      allergyAnswer: parties.allergyAnswer,
      guestCount: parties.guestCount,
      billRequestedAt: parties.billRequestedAt,
      callingAt: diningTables.callingAt,
      comingAt: diningTables.onMyWayAt,
      place: floorZones.id,
      area: floorZones.name,
      mode: effectiveTableOrdering,
      label: diningTables.label,
      today: diningTables.todayName,
      group: tableMerges.name,
      mergeId: diningTables.mergeId,
    })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .innerJoin(departments, eq(departments.id, floorZones.departmentId))
    .leftJoin(parties, visit.partyId === null ? sql`false` : eq(parties.id, visit.partyId))
    .leftJoin(tableMerges, eq(tableMerges.id, diningTables.mergeId))
    .where(eq(diningTables.id, visit.tableId));
  if (!row) throw new AppError("table.not_found", { tableId: visit.tableId });
  const { tablePayFirst } = await VENUE_SERVICE.resolveZoneContext(tx, row.place);
  const off = row.mode === "off" || (tablePayFirst && !phonePayment);
  const menuOnly = off && visit.billId === undefined;
  const service = menuOnly ? "menu_only" : await hours(row.place);
  const staffed =
    service === "open" ||
    (service === "outside_hours" &&
      visit.partyId !== null &&
      !(await VENUE_SERVICE.closedZoneIdsAt(tx, at, [row.place])).has(row.place));
  const sinceScan = (time: string | null) =>
    time && (!visit.previousParty || time > visit.previousParty.scannedAt);
  const header = (state: string, bookedFor: string | null = null) => ({
    place: row.place,
    table: { name: row.group ?? row.today ?? row.label, area: row.area },
    payFirst: tablePayFirst,
    guests: row.guestCount,
    askGuests: visit.bills.length === 0 || menuOnly || row.allergyAnswer === null,
    billRequested: !menuOnly && row.billRequestedAt !== null,
    call: !staffed
      ? "not_offered"
      : sinceScan(row.callingAt)
        ? "calling"
        : row.comingAt &&
            sinceScan(row.comingAt) &&
            at.getTime() - Date.parse(row.comingAt) < 120_000
          ? "coming"
          : "none",
    ordering: { state, bookedFor },
  });
  if (off) return header("menu_only");
  if (service !== "open") return header(service);
  if (visit.previousParty && !visit.previousParty.ready) return header("to_clear");
  const members = await tx
    .select({
      id: diningTables.id,
      needsClearingSince: diningTables.needsClearingSince,
      takenOff: diningTables.takenOff,
      inService: tableInService(diningTables.id).mapWith(Boolean),
      moving: needsMoving(diningTables.id).mapWith(Boolean),
    })
    .from(diningTables)
    .where(
      visit.previousParty
        ? inArray(diningTables.id, await memberTables(tx, visit.previousParty.id))
        : row.mergeId === null
          ? eq(diningTables.id, visit.tableId)
          : eq(diningTables.mergeId, row.mergeId),
    );
  if (visit.partyId === null && members.some((m) => m.takenOff || !m.inService || m.moving))
    return header("menu_only");
  const times: string[] = [];
  for (const member of members) {
    if (tableCondition({ ...member, held: visit.partyId !== null }) === "needs_clearing")
      return header("to_clear");
    const due = visit.partyId === null && (await booking?.(tx, at, member.id));
    if (due) times.push(due.time);
  }
  if (times.length) return header("booked_soon", times.sort()[0]);
  return header("open");
}

export async function guestTableHeader(...args: Parameters<typeof tableServiceHeader>) {
  const header = await tableServiceHeader(...args);
  if (header.ordering.state !== "open") return header;
  const [tx, visit] = args;
  const declined = await tx
    .select({ id: guestTableOrders.submissionId })
    .from(guestTableOrders)
    .where(
      and(
        inArray(guestTableOrders.tableId, approvalTables(visit.tableId)),
        eq(guestTableOrders.reason, "declined"),
      ),
    )
    .get();
  if (declined) header.ordering.state = "declined";
  return header;
}

export async function guestTips(tx: Transaction) {
  const { doc } = await readPaymentsSettings(tx);
  return doc.tipsEnabled
    ? { percents: doc.tipRates.map(Number), showTipsImmediately: doc.showTipsImmediately }
    : null;
}

export async function guestBillBalance(
  tx: Transaction,
  { billId, number, name }: { billId: string; number: number | null; name: string | null },
  now: Date,
  zoneId: string,
  language?: string,
  phoneId?: string,
  db?: Database,
  canChangeDishes = true,
) {
  const balance = await readBillBalance(tx, billId, { now, showTimeZone: true });
  const { total, received, reserved, outstanding, payments, status, saleId, cancelled } = balance;

  const { history, credits } = await guestHistory(tx, balance, { phoneId });
  const details = await guestCourses(
    tx,
    billId,
    now,
    zoneId,
    Number(outstanding) > 0 ? "owed" : Number(reserved) > 0 ? "being_paid" : "paid",
    canChangeDishes &&
      status === "open" &&
      !payments.some(
        (p) =>
          (p.state === "pending" && (p.entry !== "online" || p.kind !== "contribution")) ||
          p.refunds.some((r) => r.state === "pending"),
      ),
    language,
    phoneId,
    credits,
  );
  if (phoneId) {
    const pending = await tx
      .selectDistinct({ id: workingOrders.id })
      .from(workingOrders)
      .innerJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
      .where(and(eq(workingOrders.itemsPaidFrom, billId), eq(billPayments.state, "pending")))
      .orderBy(workingOrders.id);
    for (const { id } of pending) {
      const moved = await guestCourses(tx, id, now, zoneId, "being_paid", false, language, phoneId);
      details.setMenus = [...details.setMenus, ...moved.setMenus];
      for (const course of moved.courses) {
        const existing = details.courses.find((c) => c.courseId === course.courseId);
        if (existing) existing.dishes.push(...course.dishes);
        else details.courses = [...details.courses, course];
      }
    }
  }
  const printed = status === "placed" && !!saleId && (await hasOriginalPrint(tx, saleId));
  const tillOnly =
    (status === "placed" && !printed) ||
    (status === "settled" && Number(outstanding) > 0) ||
    (status === "open" &&
      ((!!saleId && (await isReopenedIn(tx, null, billId))) ||
        // The bill itself is counted.
        (await closesBefore(tx, billId, new Set([billId]))).size > 1));
  const tips = await guestTips(tx);
  return {
    billId,
    number,
    name,
    ...details,
    total,
    printed,
    ...(tillOnly && { tillOnly: true }),
    ...(printed &&
      !cancelled &&
      (await canPayPrintedBill(tx, billId)) && { payPrinted: true as const }),
    history,
    paid: received,
    ...(payments.some((p) => p.method === "booking_advance") && { overpaid: balance.overpaid }),
    waiting: reserved,
    ...(payments.some((p) => p.state === "pending" && p.entry !== "online") && {
      readerPending: true,
    }),
    owed: outstanding,
    tips,
    split: await readGuestSplit(tx, balance, tips !== null),
    payments: db && phoneId ? await phonePayments(tx, db, billId, phoneId, now) : [],
  };
}

export async function heldCourseGroups(tx: Transaction, partyId: string) {
  const targets = new Map<string, string>();
  for (const group of await readGroups(tx, partyId, undefined, "active")) {
    if (group.state !== "held") continue;
    for (const id of group.courseIds) if (!targets.has(id)) targets.set(id, group.id);
  }
  return targets;
}

async function guestCourses(
  tx: Transaction,
  billId: string,
  now: Date,
  zoneId: string,
  money: "owed" | "being_paid" | "paid",
  changesAllowed: boolean,
  language?: string,
  phoneId?: string,
  credits?: ReadonlyMap<string, number>,
) {
  const guest = await readGuestLanguage(tx, language);
  const { locale, languages, fallback } = guest;
  const lines = await readBillLines(tx, billId, locale, phoneId, languages.defaultLanguage);
  const cancelledDishes = await guestCancelledDishes(tx, billId, guest, { lines });
  const history = cancelledDishes.length ? { cancelledDishes } : {};
  if (!lines.length) return { ...history, courses: [], setMenus: [], discount: "0.00" };
  const { setMenus: sets, setMenuCopies } = (await readBillsSetMenus(tx, [billId], "recorded")).get(
    billId,
  )!;
  const byId = new Map(lines.map((line) => [line.id, line]));
  const setFor = new Map(sets.dishes.map((d) => [d.lineId, d.setMenuLineId]));
  const menuIds = new Set(sets.setMenus.map((m) => m.lineId));
  const { bill, worked } = await readHeldBillDiscounts(tx, billId);
  const net = new Map<string, number>();
  let discount = 0;
  for (const { id, takes, lines: changed } of worked.discounts) {
    const held = bill!.held.get(id)!;
    if (held.lineId === null && held.setMenuId === null) discount += takes;
    else {
      // Each step already includes earlier reductions on the same row.
      for (const { lineId, rows } of changed)
        net.set(
          lineId,
          rows.reduce((sum, row) => sum + row.total, 0),
        );
    }
  }
  const price = (line: TabLine) =>
    centsToDecimal(
      (net.get(line.id) ??
        decimalToCents(grossOf(line.unitPriceGross, line.quantity, line.priceQuantity))) -
        (credits?.get(line.id) ?? 0),
    );
  const setMenus = sets.setMenus.map(({ lineId: id, copyId }) => {
    const line = byId.get(id)!;
    const copy = setMenuCopies.find((c) => c.key === copyId)!;
    return {
      id,
      name: newCustomerText(copy.terms.names, line.customerName, locale, languages),
      price: price(line),
    };
  });
  const seen = await stationScreenSightings(tx);
  const darkBefore = new Date(now.getTime() - SCREEN_DARK_MS).toISOString();
  const extras = groupBy(
    lines.filter((l) => l.parentLineNo !== null),
    (l) => l.parentLineNo,
  );
  const chargedSets = new Set(setMenus.filter((m) => decimalToCents(m.price) > 0).map((m) => m.id));
  const dishes = lines
    .filter((l) => l.parentLineNo === null && !menuIds.has(l.id))
    .map((line) => {
      const children = extras.get(line.lineNo) ?? [];
      const breakdown = { dish: price(line), extras: children.map(price) };
      const amount = sumDecimals([breakdown.dish, ...breakdown.extras]);
      const setMenu = setFor.get(line.id) ?? null;
      const free = decimalToCents(amount) === 0;
      if (setMenu && !free) chargedSets.add(setMenu);
      const cancelled = stringToThousandths(line.cancelledQuantity ?? "0");
      const off = free ? cancelled : 0;
      const quantity = (stringToThousandths(line.quantity) - off) / 1000;
      return {
        ...line,
        children,
        breakdown,
        amount,
        setMenu,
        shownQuantity: quantity,
        cancelledQuantity: (cancelled - off) / 1000,
      };
    })
    .filter((line) => line.shownQuantity > 0)
    .sort((a, b) => (a.course?.displayOrder ?? 0) - (b.course?.displayOrder ?? 0));
  const menuItemIds = dishes.flatMap((line) => (line.menuItemId ? [line.menuItemId] : []));
  const ordinary = menuItemIds.length
    ? (await VENUE_SERVICE.listZoneOffers(tx, zoneId, { menuItemIds, withDefault: false })).offers
    : [];
  // Saved answers match by staff name. Resolve ties alike for the guest wording and the edit.
  const offers = [...ordinary, ...setMenuCopies.flatMap((copy) => copy.offers)].map((offer) => ({
    ...offer,
    offeredModifiers: offer.offeredModifiers.map((list) =>
      list.kind === "options"
        ? {
            ...list,
            labels: [...list.labels].sort((a, b) => Number(b.available) - Number(a.available)),
          }
        : list,
    ),
  }));
  const byItem = new Map(offers.map((offer) => [offer.id, offer]));
  const lists = new Map(
    offers.map((offer) => [offer.id, offerModifiers(offer, languages).options]),
  );
  const [order] =
    changesAllowed && money === "owed"
      ? await tx
          .select({ partyId: workingOrders.partyId })
          .from(workingOrders)
          .where(eq(workingOrders.id, billId))
      : [];
  const held = order?.partyId
    ? await heldCourseGroups(tx, order.partyId)
    : new Map<string, string>();
  const destinations = held.size
    ? (
        await tx
          .select()
          .from(kitchenCourses)
          .where(inArray(kitchenCourses.id, [...held.keys()]))
          .orderBy(kitchenCourses.displayOrder)
      ).map(({ id, name, customerNames }) => ({
        courseId: id,
        name: resolveContentText(customerNames ?? {}, locale, languages.defaultLanguage) || name,
      }))
    : [];
  const groups = [...groupBy(dishes, (l) => l.courseId).values()];
  const courses = groups.map((group, i) => ({
    courseId: group[0]!.courseId,
    name: group[0]!.course?.name ?? "",
    displayOrder: group[0]!.course?.displayOrder,
    after: group.every((l) => l.waitsInHeldGroup)
      ? (groups[i - 1]?.[0]?.course?.name ?? null)
      : null,
    dishes: group.map((line) => {
      const { children, amount, setMenu, shownQuantity, cancelledQuantity } = line;
      const offer = line.menuItemId ? byItem.get(line.menuItemId) : undefined;
      const names = guestLineNames(
        offer,
        { ...line, name: line.customerName },
        children.map((child) => ({ ...child, name: child.customerName })),
        guest,
      );
      const picks = children.map((child) => ({
        listId: child.listId,
        productId: child.productId!,
        quantity: perDishExtraPicks(child.quantity, line.quantity, child.priceQuantity),
      }));
      const options = offer ? lists.get(offer.id)! : [];
      const parts = [line, ...children];
      const screensLive = parts.every(
        (part) =>
          part.stationId === null ||
          part.firedAt === null ||
          (seen.get(part.stationId) ?? "") >= darkBefore,
      );
      const state = line.servedAt
        ? "served"
        : line.waitsInHeldGroup
          ? "held"
          : line.state === "ready" || line.state === "preparing"
            ? line.state
            : line.stationId && screensLive
              ? "not_started"
              : "sent";
      const canChange =
        changesAllowed &&
        money === "owed" &&
        decimalToCents(amount) > 0 &&
        !setMenu &&
        !line.custom &&
        !!offer &&
        (state === "held" || state === "not_started") &&
        screensLive &&
        parts.every(
          (part) =>
            !part.servedAt &&
            !part.cancelledQuantity &&
            part.listUnitPriceGross === undefined &&
            !net.has(part.id) &&
            (part.stationId === null ||
              (part.state === "queued" &&
                part.changesAfterSending !== null &&
                allowsChangeAfterSending(part.changesAfterSending, part.firedAt !== null))),
        );
      return {
        lineId: line.id,
        name: names.name,
        choices: [
          ...names.options,
          ...names.extras.map((name, i) =>
            formatNameWithQuantity(String(picks[i]!.quantity), name),
          ),
        ],
        quantity: shownQuantity,
        ...(line.unitName && { unit: resolveSnapshotText(line.unitName, locale, fallback) }),
        ...unitCode(line.hardwareUnit),
        cancelledQuantity,
        price: amount,
        ...(children.length > 0 && {
          breakdown: {
            dish: line.breakdown.dish,
            extras: children.map((child, i) => ({
              name: names.extras[i]!,
              quantity:
                (picks[i]!.quantity * shownQuantity * stringToThousandths(child.priceQuantity)) /
                1000,
              ...(child.unitName && {
                unit: resolveSnapshotText(child.unitName, locale, fallback),
              }),
              ...unitCode(child.hardwareUnit),
              price: line.breakdown.extras[i]!,
            })),
          },
        }),
        ...(canChange &&
          line.unitName &&
          !children.length && {
            unitPriceGross: line.unitPriceGross,
            priceQuantity: line.priceQuantity,
          }),
        ...((discount > 0 ||
          [setMenu ?? "", ...parts.map((part) => part.id)].some((id) => net.has(id))) && {
          discounted: true as const,
        }),
        state: state === "sent" && line.sentAt === null ? "not_started" : state,
        mine: line.mine === true,
        canChange,
        moveTo: canChange ? destinations : [],
        money:
          decimalToCents(amount) === 0 && !(setMenu && chargedSets.has(setMenu)) ? "paid" : money,
        setMenu,
        menuItemId: line.menuItemId,
        variantId: line.parentProductId ? line.productId : null,
        options: options.flatMap((list) => {
          const label = list.labels.find((candidate) =>
            asksNoNewAnswer(
              [list],
              [{ listId: list.id, labelId: candidate.id }],
              line.optionSnapshots ?? [],
            ),
          );
          return label ? [{ listId: list.id, labelId: label.id }] : [];
        }),
        extras: [...groupBy(picks, (pick) => pick.listId)].flatMap(([listId, rows]) =>
          listId
            ? [
                {
                  listId,
                  picks: rows.map(({ productId, quantity }) => ({ productId, quantity })),
                },
              ]
            : [],
        ),
      };
    }),
  }));
  return { ...history, courses, setMenus, discount: centsToDecimal(discount) };
}
