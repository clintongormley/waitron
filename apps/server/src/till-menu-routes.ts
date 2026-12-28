import { parseClosedZoneConfirmation } from "./till-request-fields.js";
import { pricedDishUnit } from "./staff-unit-names.js";
import { counterMenuDishes } from "./party-allergy.js";
import type { AllergyDish, MakerResolver } from "@waitron/module";
import {
  withTransaction,
  workingOrders,
  workingOrderLines,
  newId,
  products,
  type Transaction,
} from "@waitron/db";
import { liveVersions } from "@waitron/menu";
import { requireUuidParam, readJsonBody } from "@waitron/server-kit";
import { resolveReceiptPrinter } from "./receipt-print.js";
import { AppError, deviceOrigin, type Dining, type MenuState } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { invalid } from "./bill-allocation.js";
import type { CounterPaymentBasket } from "./bill-payment-types.js";
import {
  assertCustomQuantity,
  assertStoredCustomShape,
  isCustomLine,
  isNewCustomShape,
  isStoredCustomLine,
  screenCustomLine,
  type CustomOrderLine,
  type StoredCustomOrderLine,
} from "./custom-item.js";
import {
  customDeadEndLine,
  findDeadEnds,
  availableStations,
  type DeadEndLine,
} from "./dead-ends.js";
import { currentZoneDevice } from "./device-zones.js";
import { VENUE_SERVICE } from "./modules.js";
import { requestCfg } from "./request-config.js";
import { requireDining } from "./order-dining.js";
import { SET_MENU_DRAFT_LINE } from "./set-menu-bill.js";
import { parseSetMenuWireLines } from "./set-menu-wire-lines.js";
import { named, newOrderZoneIn } from "./till-order-zones.js";
import { readLastOrders } from "./till-last-orders.js";
import { run, runBodyCourse } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { withSessionRead, requireSession } from "./till-session.js";
import { readTillSetup, setupRevisionOf, completeTillSetup } from "./till-setup.js";
import { paysAfterSending } from "./working-order-context.js";
import { readMadeHereStations } from "./made-here.js";
import {
  extraRoutes,
  makersByLine,
  routingOnce,
  unsentDishLines,
} from "./working-order-kitchen-fire.js";
import { judgeLateUnsent } from "./working-order-late-send.js";
import { priceOrderLines, STORED_ROUTE } from "./working-order-pricing.js";
import { checkZones } from "./zone-access.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillMenuRoutes(app: Hono, deps: TillApiDeps, log: Logger): void {
  const previous: NonNullable<Parameters<typeof VENUE_SERVICE.closedOrderMenus>[3]> = new Map();
  async function withPublicationStatus<
    T extends {
      menus: readonly ({ id: string } | { menuId: string })[];
      service: MenuState["service"];
    },
  >(tx: Transaction, zoneId: string, result: T, at: Date) {
    if (!result.menus.length) {
      const hasPublishedMenu = (await liveVersions(tx, undefined, "metadata", at)).size > 0;
      return { ...result, service: { ...result.service, hasPublishedMenu } };
    }
    if (result.service.open || !result.service.zoneOpen) return result;
    const run = await VENUE_SERVICE.closedOrderMenus(tx, zoneId, at, previous);
    if (!run) return result;
    const published = new Set(result.menus.map((menu) => ("id" in menu ? menu.id : menu.menuId)));
    const menuIds = run.menuIds.filter((id) => published.has(id));
    if (!menuIds.length) return result;
    const closedOrder = { occurrenceKey: run.occurrenceKey, mainMenuId: run.menuIds[0]!, menuIds };
    return { ...result, service: { ...result.service, closedOrder } };
  }
  app.get("/api/default-service-zone/offers", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const result = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        const device = await currentZoneDevice(tx, session);
        const selection = await VENUE_SERVICE.readDeviceZoneSelection(tx, device.deviceId);
        const counters = selection.zones.filter(
          (zone) => zone.serviceMode !== "table_tab" && selection.selectedZoneIds.includes(zone.id),
        );
        let context: Awaited<ReturnType<typeof VENUE_SERVICE.resolveZoneContext>>;
        if (device.formFactor !== "kds") {
          const zoneId =
            counters.find((zone) => zone.id === selection.startingZoneId)?.id ?? counters[0]?.id;
          if (zoneId === undefined)
            throw new AppError("device_profile.no_service_zone", {
              profileId: device.deviceProfileId,
            });
          context = await VENUE_SERVICE.resolveZoneContext(tx, zoneId);
        } else {
          context = await VENUE_SERVICE.resolveNewOrderZone(tx, {
            profileId: device.deviceProfileId,
          });
        }
        const policy = await VENUE_SERVICE.resolveSalePolicy(tx, context.zoneId);
        const takeawayVat = await VENUE_SERVICE.venueChargesTakeawayVat(tx);
        const at = new Date();
        return {
          context: {
            ...context,
            dining: VENUE_SERVICE.diningStartOf(policy, takeawayVat, "basket"),
          },
          zones: (await VENUE_SERVICE.listServiceZones(tx)).filter((zone) =>
            counters.some((counter) => counter.id === zone.id),
          ),
          ...(await withPublicationStatus(
            tx,
            context.zoneId,
            await VENUE_SERVICE.listZoneOffers(tx, context.zoneId, { at }),
            at,
          )),
        };
      });
      return c.json(result);
    }),
  );

  // The offers available in one service zone. The zone decides both the visible menus and the
  // payment flow; the menu-item id in each offer is the selling identity and may price the same
  // product differently from another zone's menu.
  app.get("/api/service-zones/:zoneId/offers", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const zoneId = requireUuidParam(c.req.param("zoneId"), "ServiceZoneId");
      const result = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        await checkZones(tx, session, [{ zoneId }]);
        const context = await VENUE_SERVICE.resolveZoneContext(tx, zoneId);
        const policy = await VENUE_SERVICE.resolveSalePolicy(tx, zoneId);
        const takeawayVat = await VENUE_SERVICE.venueChargesTakeawayVat(tx);
        const at = new Date();
        return {
          context: {
            ...context,
            dining: VENUE_SERVICE.diningStartOf(policy, takeawayVat, "basket"),
          },
          ...(await withPublicationStatus(
            tx,
            zoneId,
            await VENUE_SERVICE.listZoneOffers(tx, zoneId, { at }),
            at,
          )),
        };
      });
      return c.json(result);
    }),
  );

  app.get("/api/menu-state", (c) =>
    run(c, log, async () => {
      const { state, setupRead } = await withSessionRead(deps, c, async (tx, session) => {
        const { device } = session;
        const asked = c.req.query("zoneId");
        const zoneId = asked === undefined ? undefined : requireUuidParam(asked, "ServiceZoneId");
        if (zoneId !== undefined) await checkZones(tx, session, [{ zoneId }]);
        const zone =
          zoneId === undefined
            ? (
                await VENUE_SERVICE.resolveNewOrderZone(tx, {
                  profileId: device.deviceProfileId,
                })
              ).zoneId
            : (await VENUE_SERVICE.resolveZoneContext(tx, zoneId)).zoneId;
        const at = new Date();
        const menuState = await withPublicationStatus(
          tx,
          zone,
          await VENUE_SERVICE.menuState(tx, zone, at),
          at,
        );
        const defaultMenuId = await VENUE_SERVICE.resolveDefaultMenu(
          tx,
          zone,
          at,
          menuState.menus.map((menu) => menu.menuId),
        );
        const setupRead = await readTillSetup(tx, deps, device);
        const dining = VENUE_SERVICE.diningStartOf(
          await VENUE_SERVICE.resolveSalePolicy(tx, zone),
          setupRead.setup.takeawayVat,
          "basket",
        );
        return { state: { ...menuState, defaultMenuId, dining }, setupRead };
      });
      return c.json({
        ...state,
        setupRevision: setupRevisionOf(
          completeTillSetup(setupRead, deps.cloudEmergency?.() ?? null),
        ),
      });
    }),
  );

  app.get("/api/last-orders", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const zoneId = requireUuidParam(c.req.query("zoneId") ?? "", "ServiceZoneId");
      const asked = c.req.query("billId");
      const billId =
        asked === undefined ? null : requireUuidParam(asked, "WorkingOrderId").toLowerCase();
      const state = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        await checkZones(tx, session, [
          { zoneId },
          ...(billId === null ? [] : [{ orderId: billId }]),
        ]);
        return readLastOrders(tx, zoneId, billId, new Date());
      });
      return c.json(state);
    }),
  );

  app.post("/api/dead-ends/sale", (c) =>
    runBodyCourse(c, log, async () => {
      const session = await requireSession(deps, c);
      const cfg = requestCfg(deps.cfg, session);
      const body = await readJsonBody<{
        step: "pay" | "place" | "edit";
        closedOrder?: unknown;
        lines: (
          | (CounterPaymentBasket["lines"][number] & { workingOrderLineId?: string })
          | StoredCustomOrderLine
        )[];
        zoneId?: string;
        workingOrderId?: string;
        dining?: unknown;
      }>(c);
      if (!Array.isArray(body.lines) || !["pay", "place", "edit"].includes(body.step))
        throw invalid("lines");
      const lines = parseSetMenuWireLines(body.lines);
      const requestedDining = body.dining === undefined ? undefined : requireDining(body.dining);
      if (body.workingOrderId !== undefined)
        requireUuidParam(body.workingOrderId, "WorkingOrderId");
      if (body.zoneId !== undefined) requireUuidParam(body.zoneId, "ServiceZoneId");
      const answer = await withTransaction(deps.db, async (tx) => {
        await checkZones(
          tx,
          session,
          named(
            body.zoneId !== undefined && { zoneId: body.zoneId },
            body.workingOrderId !== undefined && { orderId: body.workingOrderId },
          ),
        );
        // As a save refuses them, whether or not the kitchen is asked about the line.
        for (const line of lines) if (isStoredCustomLine(line)) assertStoredCustomShape(line);
        const at = new Date();
        const order =
          body.workingOrderId === undefined
            ? undefined
            : (
                await tx
                  .select({
                    id: workingOrders.id,
                    partyId: workingOrders.partyId,
                    status: workingOrders.status,
                    dining: workingOrders.dining,
                  })
                  .from(workingOrders)
                  .where(eq(workingOrders.id, body.workingOrderId))
              )[0];
        const context =
          order === undefined ? null : await VENUE_SERVICE.findOrderContext(tx, order.id);
        const zoneId =
          order === undefined
            ? await newOrderZoneIn(tx, session, lines.length, body.zoneId)
            : context?.zoneId;
        const zone =
          context ??
          (zoneId === undefined ? undefined : await VENUE_SERVICE.resolveZoneContext(tx, zoneId));
        const mode = zone?.serviceMode ?? "prepay";
        const unsent = order === undefined ? undefined : await unsentDishLines(tx, order.id);
        const unsentCount = unsent?.length ?? lines.length;
        const sends =
          body.step === "pay"
            ? unsentCount > 0 &&
              (mode === "prepay" ||
                (order?.partyId !== null && order?.partyId !== undefined
                  ? false
                  : paysAfterSending(mode)))
            : body.step === "place"
              ? unsentCount > 0
              : lines.length > 0;
        const remaining = new Set(unsent?.map((row) => row.id));
        const excluded = new Set<string>();
        const savedRoutes = new Map<string, SavedRoute>();
        const storedCustom = new Map<
          string,
          { name: string; productId: string; makeAt: string | null }
        >();
        if (order !== undefined) {
          const rows = await tx
            .select({
              id: workingOrderLines.id,
              name: workingOrderLines.name,
              productId: workingOrderLines.productId,
              makeAt: workingOrderLines.makeAtStationId,
              customItemKey: products.customItemKey,
              lateStationId: workingOrderLines.lateStationId,
              latePeriodId: workingOrderLines.latePeriodId,
              offerDepartmentId: workingOrderLines.offerDepartmentId,
              role: workingOrderLines.setMenuRole,
            })
            .from(workingOrderLines)
            .leftJoin(products, eq(products.id, workingOrderLines.productId))
            .where(eq(workingOrderLines.workingOrderId, order.id));
          for (const row of rows) {
            if (row.customItemKey !== null && row.productId !== null)
              storedCustom.set(row.id, {
                name: row.name,
                productId: row.productId,
                makeAt: row.makeAt,
              });
            if (row.role === "set_menu" || !remaining.has(row.id)) excluded.add(row.id);
            savedRoutes.set(row.id, row);
          }
        }
        const active = lines.flatMap((line, index) =>
          line.workingOrderLineId !== undefined && excluded.has(line.workingOrderLineId)
            ? []
            : [{ line, key: String(index) }],
        );
        // Custom lines name no menu dish: they are asked about apart from the priced ones. A line
        // with a `custom` key of neither shape is refused, as pricing would refuse it.
        const isCustom = (
          line: (typeof lines)[number],
        ): line is Extract<typeof line, CustomOrderLine | StoredCustomOrderLine> => {
          if (isNewCustomShape(line) || isStoredCustomLine(line)) return true;
          if (isCustomLine(line)) throw invalid("lines");
          return false;
        };
        const menuActive = active.flatMap(({ line, key }) =>
          isCustom(line) ? [] : [{ line, key }],
        );
        let dining: Dining | undefined;
        const orderDining = async () =>
          (dining ??=
            order?.dining ??
            (await VENUE_SERVICE.resolveOrderDining(
              tx,
              zoneId!,
              requestedDining,
              body.step === "pay" ? "basket" : undefined,
            )));
        if (
          sends &&
          order === undefined &&
          zoneId !== undefined &&
          menuActive.some(({ line }) => line[SET_MENU_DRAFT_LINE] !== undefined)
        )
          await orderDining();
        const routing = routingOnce(tx, at);
        if (
          sends &&
          order &&
          unsent &&
          menuActive.some(({ line }) => line.workingOrderLineId !== undefined)
        ) {
          const pending = await judgeLateUnsent(tx, order.id, unsent, routing);
          for (const dish of pending?.late ?? []) {
            if (body.step === "pay" && !dish.noPreparation) continue;
            const saved = savedRoutes.get(dish.lineId);
            if (saved) {
              saved.latePeriodId = dish.periodId;
              saved.lateStationId = dish.stationId ?? null;
            }
          }
        }
        const previewId = body.workingOrderId ?? newId();
        const priced =
          sends && menuActive.length > 0
            ? await priceOrderLines(
                tx,
                cfg,
                previewId,
                menuActive.map(({ line }) =>
                  line.workingOrderLineId === undefined
                    ? line
                    : { ...line, [STORED_ROUTE]: true as const },
                ),
                zoneId ?? undefined,
                undefined,
                "ignore",
                zoneId !== undefined &&
                  menuActive.some(({ line }) => line.workingOrderLineId === undefined)
                  ? "quote"
                  : "none",
                undefined,
                routing,
                parseClosedZoneConfirmation(undefined, session.personId, body.closedOrder),
              )
            : null;
        const parents = priced?.lineRows.filter((line) => line.parentLineId === null) ?? [];
        const asked: DeadEndLine[] = [];
        const byParent = new Map<string, SavedRoute>();
        if (sends) {
          let menuIndex = 0;
          for (const { line, key } of active) {
            const makeAt = line.makeAt ?? null;
            if (!isCustom(line)) {
              const parent = parents[menuIndex++]!;
              const saved = line.workingOrderLineId && savedRoutes.get(line.workingOrderLineId);
              if (saved) byParent.set(parent.id!, saved);
              asked.push({
                key,
                productId: parent.productId!,
                ...pricedDishUnit(parent),
                quantity: line.quantity,
                makeAt,
              });
              continue;
            }
            if (isStoredCustomLine(line)) {
              assertCustomQuantity(line.quantity);
              // As a save refuses a custom line's id the order does not hold.
              const stored = storedCustom.get(line.workingOrderLineId);
              if (stored === undefined) throw invalid("lines");
              asked.push(
                ...customDeadEndLine({
                  key,
                  name: stored.name,
                  productId: stored.productId,
                  quantity: line.quantity,
                  makeAt: line.makeAt === undefined ? stored.makeAt : line.makeAt,
                }),
              );
              continue;
            }
            const screened = screenCustomLine(
              line as unknown as Record<string | symbol, unknown>,
              await orderDining(),
              "routing",
            );
            asked.push(
              ...customDeadEndLine({
                key,
                name: screened.name,
                quantity: line.quantity,
                makeAt: screened.makeAt,
              }),
            );
          }
        }
        const deadEnds = sends ? await findDeadEnds(tx, zoneId ?? null, asked, at) : [];
        const prepare =
          deadEnds.some((dish) => dish.why === "switched_off") ||
          (sends &&
            (await needsPreparation(
              await routing(),
              zoneId ?? null,
              zone?.departmentId ?? null,
              await readMadeHereStations(tx, session.deviceId),
              priced,
              asked,
              byParent,
            )));
        const askAllergy =
          prepare &&
          order?.partyId == null &&
          (!order || order.status === "open" || order.status === "placed");
        const menu = askAllergy && priced ? counterMenuDishes(priced) : [];
        let next = 0;
        return {
          sends,
          needsPreparation: prepare,
          ...(askAllergy && {
            allergy: {
              snapshot: order
                ? await VENUE_SERVICE.readPartyAllergy(tx, { orderId: order.id })
                : null,
              dishes: active.map(({ line, key }): AllergyDish => {
                const id = line.workingOrderLineId;
                const dish = isCustom(line)
                  ? {
                      name: isStoredCustomLine(line)
                        ? storedCustom.get(line.workingOrderLineId)!.name
                        : line.custom.name,
                      allergens: null,
                      extras: [],
                    }
                  : menu[next++]!;
                return {
                  ...dish,
                  line:
                    id === undefined
                      ? { kind: "submitted", groupIndex: 0, lineIndex: Number(key) }
                      : { kind: "working", id },
                  billId: previewId,
                  quantity: line.quantity,
                  offeredBefore: false,
                  sentAt: null,
                };
              }),
            },
          }),
          numbered:
            zoneId !== undefined &&
            (await VENUE_SERVICE.resolveSalePolicy(tx, zoneId)).collectionNumber === "numbered" &&
            (await resolveReceiptPrinter(tx, deviceOrigin(session.deviceId))) !== undefined,
          deadEnds,
          stations: await availableStations(tx, at),
        };
      });
      return c.json(answer);
    }),
  );
}

type SavedRoute = {
  offerDepartmentId: string | null;
  lateStationId: string | null;
  latePeriodId: string | null;
};

async function needsPreparation(
  resolver: MakerResolver,
  zoneId: string | null,
  departmentId: string | null,
  here: ReadonlySet<string>,
  priced: Awaited<ReturnType<typeof priceOrderLines>> | null,
  asked: readonly DeadEndLine[],
  byParent: ReadonlyMap<string, SavedRoute>,
): Promise<boolean> {
  const stations = await resolver.stations();
  for (const line of asked) {
    if (line.makeAt && stations.get(line.makeAt)?.active && !here.has(line.makeAt)) return true;
    if (line.name !== undefined && !stations.get(line.makeAt ?? "")?.active) {
      const fallback = await resolver.uncategorisedMaker(zoneId);
      if (
        fallback.kind === "made" &&
        fallback.route.kind === "station" &&
        !here.has(fallback.route.stationId)
      )
        return true;
    }
  }
  if (!priced) return false;
  const offers = new Map(priced.offers.offers.map((offer) => [offer.id, offer]));
  const rows = priced.lineRows.map((row, i) => {
    const { late, setMenuOffer, menuItemId } = priced.lineContexts[i]!;
    const saved = byParent.get(row.parentLineId ?? row.id!);
    return {
      id: row.id!,
      productId: row.productId ?? null,
      parentLineId: row.parentLineId ?? null,
      latePeriodId: saved?.latePeriodId ?? late?.periodId ?? null,
      lateStationId: saved?.lateStationId ?? late?.stationId ?? null,
      menuId: (setMenuOffer?.offer ?? offers.get(menuItemId))?.menuId ?? null,
      offerDepartmentId: saved ? saved.offerDepartmentId : departmentId,
      makeAtStationId: row.makeAtStationId ?? null,
    };
  });
  const dishes = rows.filter((row) => row.parentLineId === null);
  const routes = await makersByLine(
    resolver,
    zoneId,
    dishes.filter((row) => !row.makeAtStationId),
  );
  const places = new Map<
    string,
    { stationId: string | null; productId: string | null; chosenStation: boolean }
  >();
  for (const dish of dishes) {
    const outcome = routes.get(dish.id);
    if (!dish.makeAtStationId && outcome?.kind !== "made") continue;
    const stationId =
      dish.makeAtStationId ??
      (outcome?.kind === "made" && outcome.route.kind === "station"
        ? outcome.route.stationId
        : null);
    if (stationId && !here.has(stationId)) return true;
    places.set(dish.id, {
      stationId,
      productId: dish.productId,
      chosenStation: !!dish.makeAtStationId,
    });
  }
  const extras = rows.filter((row) => row.parentLineId !== null && places.has(row.parentLineId));
  const decisions = await extraRoutes(resolver, zoneId, places, extras);
  return [...decisions.values()].some(
    (decision) => decision.kind === "made" && !here.has(decision.stationId),
  );
}
