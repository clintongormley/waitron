import type { ClosedZoneConfirmation } from "@waitron/module";
import { confirmedClosedMenus } from "./closed-zone-refusal.js";
import "./errors.js";
import {
  type Transaction,
  kitchenStations,
  workingOrderLines,
  products,
  workingOrders,
  readVenueClock,
} from "@waitron/db";
import type { LastOrderService } from "@waitron/module";
import { venueMomentAt } from "@waitron/reporting";
import { AppError } from "@waitron/shared";
import {
  lastOrderDishes,
  lastOrdersInstant,
  offeredKey,
  stopInstant,
  stopInstants,
  type LastOrdersDecision,
} from "@waitron/venue-service";
import { inArray, eq } from "drizzle-orm";
import type { LateSendConfirmation } from "./late-send.js";
import { VENUE_SERVICE } from "./modules.js";
import { makersByLine, type FireableLine, routingOnce } from "./working-order-kitchen-fire.js";

/** For a dish the last-orders rule did not place, as when nothing makes it in its period: its
 *  ended period's own routing. */
export async function endedPeriodMakers(
  zoneId: string,
  lines: readonly { id: string; productId: string; periodId: string | null }[],
  routing: ReturnType<typeof routingOnce>,
) {
  return makersByLine(
    await routing(),
    zoneId,
    lines.map(({ periodId, ...line }) => ({
      ...line,
      latePeriodId: periodId,
      lateStationId: null,
      menuId: null,
      offerDepartmentId: null,
    })),
  );
}

type LateDish = {
  menuId: string;
  menuItemId: string;
  periodName: string;
  stationId?: string;
  stoppedAt: string | null;
  /** On a send of stored dishes, the stored line the refusal names. */
  namedId?: string;
};

/** When `stationId`, or with none the period itself, stopped for the latest run of `periodId`
 *  ended by `service`'s minute. */
export function endedStop(
  service: LastOrderService | undefined,
  periodId: string | null,
  stationId: string | undefined,
): string | null {
  const run = service?.runs
    .filter((entry) => entry.periodId === periodId && entry.end <= service.minute)
    .at(-1);
  const route = stationId === undefined ? null : { kind: "station" as const, stationId };
  return run === undefined ? null : stopInstant(service!, run, route);
}

/** Every late dish's menu is confirmed, and its station too when the confirmation names any. */
export function coversLateDishes(
  lateSend: LateSendConfirmation | undefined,
  late: readonly LateDish[],
): lateSend is LateSendConfirmation {
  return (
    lateSend !== undefined &&
    late.every(
      ({ menuId, stationId }) =>
        lateSend.menuIds.has(menuId) &&
        (lateSend.stationIds === undefined ||
          stationId === undefined ||
          lateSend.stationIds.has(stationId)),
    )
  );
}

/** The stations `late` asks, each with the latest stop among its dishes and, on a send of stored
 * dishes, the stored lines it asks: two lines of one dish can ask different stations. No station:
 * its period. */
async function lateStations(tx: Transaction, late: readonly LateDish[]) {
  const ids = [...new Set(late.flatMap(({ stationId }) => stationId ?? []))];
  const names = new Map(
    ids.length === 0
      ? []
      : (
          await tx
            .select({ id: kitchenStations.id, name: kitchenStations.name })
            .from(kitchenStations)
            .where(inArray(kitchenStations.id, ids))
        ).map(({ id, name }) => [id, name]),
  );
  const stations = new Map<
    string | null,
    {
      stationId: string | null;
      name: string;
      stoppedAt: string | null;
      menuItemIds: string[];
      workingOrderLineIds?: string[];
    }
  >();
  for (const { stationId = null, menuItemId, periodName, stoppedAt, namedId } of late) {
    let held = stations.get(stationId);
    if (held === undefined) {
      const name = stationId === null ? periodName : names.get(stationId)!;
      held = { stationId, name, stoppedAt, menuItemIds: [] };
      stations.set(stationId, held);
    }
    if (!held.menuItemIds.includes(menuItemId)) held.menuItemIds.push(menuItemId);
    if (namedId !== undefined) {
      held.workingOrderLineIds ??= [];
      if (!held.workingOrderLineIds.includes(namedId)) held.workingOrderLineIds.push(namedId);
    }
    if (stoppedAt !== null && (held.stoppedAt === null || stoppedAt > held.stoppedAt))
      held.stoppedAt = stoppedAt;
  }
  return [...stations.values()];
}

export async function lateDishesQuestion(
  tx: Transaction,
  departmentId: string,
  late: readonly LateDish[],
  needsManager: boolean,
  lineIds?: readonly string[],
) {
  return {
    departmentId,
    menus: [...new Map(late.map(({ menuId, periodName }) => [menuId, periodName]))].map(
      ([menuId, periodName]) => ({ menuId, periodName }),
    ),
    menuItemIds: [...new Set(late.map((dish) => dish.menuItemId))],
    needsManager,
    ...(lineIds === undefined ? {} : { workingOrderLineIds: [...lineIds] }),
    stations: await lateStations(tx, late),
    timeZone: (await readVenueClock(tx)).timeZone,
  };
}

/**
 * Refuses `menu_period.ended` unless `lateSend` covers every dish of `late`, naming `lineIds`
 * when stored lines are being sent; otherwise the person recorded as confirming.
 */
export async function confirmLateDishes(
  tx: Transaction,
  departmentId: string,
  late: readonly LateDish[],
  lateSend: LateSendConfirmation | undefined,
  lineIds?: readonly string[],
): Promise<string> {
  const needsManager = await VENUE_SERVICE.readLateSendNeedsManager(tx, departmentId);
  if (!coversLateDishes(lateSend, late)) {
    throw new AppError(
      "menu_period.ended",
      await lateDishesQuestion(tx, departmentId, late, needsManager, lineIds),
    );
  }
  return lateSend.confirm(tx, needsManager);
}
/**
 * How a send treats a stored dish past last orders: `ask` refuses it unless
 * the request confirms it, `"mark"` marks it with no confirmer.
 */
export type LateUnsentMode =
  { ask: LateSendConfirmation | undefined; zoneConfirmation?: ClosedZoneConfirmation } | "mark";
/**
 * Judge stored dishes about to fire as entry judges a new one, and mark the late ones before they
 * fire, so their tickets print the mark. A dish already marked was judged when it was entered or by
 * an earlier send. Cutoffs use the stored department and the receiving zone's routes.
 */
export async function lateUnsentDishes(
  tx: Transaction,
  orderId: string,
  lines: readonly FireableLine[],
  mode: LateUnsentMode,
  routing = routingOnce(tx, new Date()),
): Promise<void> {
  const judged = await judgeLateUnsent(
    tx,
    orderId,
    lines,
    routing,
    mode === "mark" ? undefined : mode.zoneConfirmation,
  );
  if (judged === null) return;
  const { departmentId, late } = judged;
  const asking = late.filter(({ noPreparation }) => noPreparation !== true);
  const confirmedBy =
    mode === "mark" || asking.length === 0
      ? null
      : await confirmLateDishes(tx, departmentId, asking, mode.ask, [
          ...new Set(asking.map(({ namedId }) => namedId)),
        ]);
  await VENUE_SERVICE.recordLateSendMarks(
    tx,
    late.map(({ lineId, periodId, periodName, stationId, noPreparation }) => ({
      lineId,
      periodId: noPreparation === true || confirmedBy !== null ? periodId : null,
      stationId: confirmedBy === null ? undefined : stationId,
      periodName,
      confirmedBy: noPreparation === true ? null : confirmedBy,
    })),
  );
}

interface LateUnsentDish {
  lineId: string;
  /** The stored line a refusal names: an extra's dish when the extra is judged without it. */
  namedId: string;
  /** The dish whose product the also-sold rule reads. */
  dishId: string;
  menuId: string;
  menuItemId: string;
  periodId: string | null;
  periodName: string;
  stationId?: string;
  stoppedAt: string | null;
  noPreparation?: true;
}
/** A late dish the last-orders rule did not place, with the service its period ran in. */
type EndedDish = Omit<LateUnsentDish, "stoppedAt"> & { lastOrders: LastOrderService | undefined };
type LineContext = Awaited<ReturnType<typeof VENUE_SERVICE.listLineContexts>>[number];

export async function judgeLateUnsent(
  tx: Transaction,
  orderId: string,
  lines: readonly Pick<FireableLine, "id" | "parentLineId">[],
  routing: ReturnType<typeof routingOnce>,
  confirmation?: ClosedZoneConfirmation,
): Promise<{ departmentId: string; late: LateUnsentDish[] } | null> {
  if (lines.length === 0) return null;
  const order = await VENUE_SERVICE.findOrderContext(tx, orderId);
  if (order === null) return null;
  const extras = await tx
    .select({ id: workingOrderLines.id, parentLineId: workingOrderLines.parentLineId })
    .from(workingOrderLines)
    .where(
      inArray(
        workingOrderLines.parentLineId,
        lines.map((line) => line.id),
      ),
    );
  const marked = await VENUE_SERVICE.readLateSendMarks(tx, [
    ...lines.map((line) => line.id),
    ...extras.map((extra) => extra.id),
  ]);
  // A marked dish was judged with the extras it had then, which carry its mark; one stored on it
  // since is judged on its own.
  const pending = [
    ...lines
      .filter((line) => !marked.has(line.id))
      .map((line) => ({ lineId: line.id, namedId: line.id, dishId: line.parentLineId ?? line.id })),
    ...extras
      .filter((extra) => !marked.has(extra.id) && marked.has(extra.parentLineId!))
      .map((extra) => ({
        lineId: extra.id,
        namedId: extra.parentLineId!,
        dishId: extra.parentLineId!,
      })),
  ];
  if (pending.length === 0) return null;
  const { at: now } = routing;
  const zone = await VENUE_SERVICE.resolveZoneContext(tx, order.zoneId);
  const service = await VENUE_SERVICE.resolveDepartmentService(tx, zone.departmentId, now, {
    zone: "all",
  });
  const periodOf = new Map(service.endedMenus.map((menu) => [menu.menuId, menu]));
  const contexts = await VENUE_SERVICE.listLineContexts(tx, orderId);
  const contextOf = new Map(contexts.map((context) => [context.workingOrderLineId, context]));
  const settings = new Map([[service.departmentId, service.lastOrders]]);
  for (const { lineId } of pending) {
    const departmentId = contextOf.get(lineId)?.departmentId;
    if (departmentId !== undefined && !settings.has(departmentId))
      settings.set(departmentId, await (await routing()).lastOrdersFor(departmentId));
  }
  const routed = new Map<string, LastOrdersDecision>();
  const stops = new Map<string, string | null>();
  if ([...settings.values()].some((service) => service !== undefined)) {
    const stored = await tx
      .select({ id: workingOrderLines.id, productId: workingOrderLines.productId })
      .from(workingOrderLines)
      .where(
        inArray(
          workingOrderLines.id,
          pending.map(({ dishId }) => dishId),
        ),
      );
    const productOf = new Map(stored.map(({ id, productId }) => [id, productId]));
    const candidates = pending.flatMap(({ lineId, dishId }) => {
      const context = contextOf.get(lineId);
      const productId = productOf.get(dishId);
      return context === undefined || productId == null
        ? []
        : [{ key: lineId, menuId: context.menuId, productId, departmentId: context.departmentId }];
    });
    for (const [departmentId, service] of settings) {
      const dishes = candidates.filter((line) => line.departmentId === departmentId);
      const decisions = await lastOrderDishes(service, zone.zoneId, dishes, routing);
      for (const [id, stoppedAt] of await stopInstants(
        service!,
        zone.zoneId,
        dishes,
        decisions,
        routing,
      ))
        stops.set(id, stoppedAt);
      for (const [id, decision] of decisions) routed.set(id, decision);
    }
  }
  let closedMenus: readonly string[] | undefined;
  const hours = service.lastOrders;
  const next =
    service.periodOccurrenceKey === null &&
    hours?.runs.find((run) => run.start > hours.minute && run.start < run.end);
  let openedAt: string | undefined;
  const cutoffLate: LateUnsentDish[] = [];
  const ended: EndedDish[] = [];
  const unplaced: { line: (typeof pending)[number]; context: LineContext }[] = [];
  for (const line of pending) {
    const context = contextOf.get(line.lineId);
    if (context === undefined) continue;
    if (
      hours &&
      next &&
      context.departmentId === zone.departmentId &&
      next.menuIds.includes(context.menuId) &&
      periodOf.has(context.menuId) &&
      (!confirmation?.closedOrder ||
        (confirmation.closedOrder.zoneId === zone.zoneId &&
          confirmation.closedOrder.occurrenceKey === next.occurrenceKey))
    ) {
      // A shared menu alone cannot distinguish a saved lunch from an early dinner.
      const prior = [...hours.runs]
        .reverse()
        .find((run) => run.end <= hours.minute && run.menuIds.includes(context.menuId));
      if (prior) {
        openedAt ??= (
          await tx
            .select({ at: workingOrders.openedAt })
            .from(workingOrders)
            .where(eq(workingOrders.id, orderId))
        )[0]!.at;
        if (openedAt >= lastOrdersInstant(hours, prior.end)) continue;
      }
    }
    const decision = routed.get(line.lineId);
    if (decision !== undefined) {
      if (decision.stopped)
        cutoffLate.push({
          ...line,
          menuId: context.menuId,
          menuItemId: context.menuItemId,
          ...decision.run,
          stoppedAt: stops.get(line.lineId)!,
          ...(decision.route.kind === "station"
            ? { stationId: decision.route.stationId }
            : { noPreparation: true }),
        });
      continue;
    }
    if (service.orderableMenuIds.includes(context.menuId)) continue;
    const period = periodOf.get(context.menuId);
    if (period === undefined) {
      if (context.departmentId === zone.departmentId) {
        // Payment and recall judge already accepted lines after Park clears the choice.
        closedMenus ??= confirmation?.closedOrder
          ? await confirmedClosedMenus(tx, zone.zoneId, now, confirmation)
          : ((await VENUE_SERVICE.closedOrderMenus(tx, zone.zoneId, now))?.menuIds ?? []);
        if (closedMenus.includes(context.menuId)) continue;
      }
      unplaced.push({ line, context });
    } else
      ended.push({
        ...line,
        ...period,
        menuItemId: context.menuItemId,
        lastOrders: service.lastOrders,
      });
  }
  ended.push(...(await unplacedLateDishes(tx, orderId, service, unplaced, now)));
  const dishes =
    ended.length === 0
      ? []
      : await tx
          .select({
            id: workingOrderLines.id,
            productId: workingOrderLines.productId,
            parentProductId: products.parentId,
          })
          .from(workingOrderLines)
          .innerJoin(products, eq(products.id, workingOrderLines.productId))
          .where(inArray(workingOrderLines.id, [...new Set(ended.map(({ dishId }) => dishId))]));
  const soldAs = new Map(
    dishes.map((dish) => [
      dish.id,
      dish.parentProductId === null
        ? { productId: dish.productId!, variantId: null }
        : { productId: dish.parentProductId, variantId: dish.productId! },
    ]),
  );
  const alsoSold =
    ended.length === 0
      ? new Set<string>()
      : await VENUE_SERVICE.productsOfferedIn(
          tx,
          zone.zoneId,
          service.orderableMenuIds,
          [...soldAs.values()],
          { includeSetMenus: true },
        );
  const stopped = ended.filter(({ dishId }) => {
    const sold = soldAs.get(dishId)!;
    return !alsoSold.has(offeredKey(sold.productId, sold.variantId));
  });
  const legacyMakers =
    stopped.length === 0
      ? undefined
      : await endedPeriodMakers(
          zone.zoneId,
          stopped.map(({ lineId, dishId, periodId }) => {
            const { productId, variantId } = soldAs.get(dishId)!;
            return { id: lineId, productId: variantId ?? productId, periodId };
          }),
          routing,
        );
  const late = [...cutoffLate];
  for (const { lastOrders, ...dish } of stopped) {
    const maker = legacyMakers?.get(dish.lineId);
    const route = maker?.kind === "made" ? maker.route : undefined;
    late.push({
      ...dish,
      stoppedAt: endedStop(
        lastOrders,
        dish.periodId,
        route?.kind === "station" ? route.stationId : undefined,
      ),
      ...(route?.kind === "no_preparation"
        ? { noPreparation: true }
        : { stationId: route?.stationId }),
    });
  }
  if (late.length === 0) return null;
  // A late dish's extras are judged with it, as entry marks them with it.
  const lateDish = new Map(late.map((dish) => [dish.lineId, dish]));
  for (const extra of extras) {
    const dish = lateDish.get(extra.parentLineId!);
    if (dish !== undefined && !marked.has(extra.id)) late.push({ ...dish, lineId: extra.id });
  }
  return { departmentId: service.departmentId, late };
}
/**
 * The late ones of stored lines whose menu the order's department neither sells nor ended today,
 * judged by the department they were stored in. When that one neither sells the menu now nor ended
 * it today, or is gone, no stored row names the period the line was taken under, so the line is late
 * under its menu's name, and only on the business day its order was opened, as no line records when
 * it was added.
 */
async function unplacedLateDishes(
  tx: Transaction,
  orderId: string,
  orderService: DepartmentServiceOf,
  unplaced: readonly {
    line: Pick<LateUnsentDish, "lineId" | "namedId" | "dishId">;
    context: LineContext;
  }[],
  now: Date,
): Promise<EndedDish[]> {
  const services = new Map<string, DepartmentServiceOf | null>([
    [orderService.departmentId, orderService],
  ]);
  let storedToday: boolean | undefined;
  const late: EndedDish[] = [];
  for (const { line, context } of unplaced) {
    if (!services.has(context.departmentId))
      services.set(
        context.departmentId,
        await activeDepartmentService(tx, context.departmentId, now),
      );
    const own = services.get(context.departmentId)!;
    if (own?.orderableMenuIds.includes(context.menuId) === true) continue;
    const ownPeriod = own?.endedMenus.find((menu) => menu.menuId === context.menuId);
    if (ownPeriod === undefined && !(storedToday ??= await openedToday(tx, orderId, now))) continue;
    late.push({
      ...line,
      menuId: context.menuId,
      menuItemId: context.menuItemId,
      periodId: ownPeriod?.periodId ?? null,
      periodName: ownPeriod?.periodName ?? context.menuName,
      lastOrders: own?.lastOrders,
    });
  }
  return late;
}
type DepartmentServiceOf = Awaited<ReturnType<typeof VENUE_SERVICE.resolveDepartmentService>>;
export type EndedMenu = DepartmentServiceOf["endedMenus"][number];
/** The department's service now, or null when it has been removed. */
async function activeDepartmentService(
  tx: Transaction,
  departmentId: string,
  now: Date,
): Promise<DepartmentServiceOf | null> {
  try {
    return await VENUE_SERVICE.resolveDepartmentService(tx, departmentId, now, { zone: "all" });
  } catch (error) {
    if (error instanceof AppError && error.code === "department.not_found") return null;
    throw error;
  }
}
/** Whether the order was opened on the business day `now` falls in. */
async function openedToday(tx: Transaction, orderId: string, now: Date): Promise<boolean> {
  const [order] = await tx
    .select({ openedAt: workingOrders.openedAt })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  if (order === undefined) return false;
  const clock = await readVenueClock(tx);
  const today = venueMomentAt(now, clock)?.businessDay;
  return (
    today !== undefined && venueMomentAt(new Date(order.openedAt), clock)?.businessDay === today
  );
}
