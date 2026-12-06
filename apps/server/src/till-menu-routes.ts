import {
  withTransaction,
  workingOrders,
  workingOrderLines,
  ticketItems,
  newId,
  products,
} from "@waitron/db";
import { requireUuidParam, readJsonBody } from "@waitron/server-kit";
import { AppError, type Dining } from "@waitron/shared";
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
import { requireSession } from "./till-session.js";
import { readTillSetup, setupRevisionOf, completeTillSetup } from "./till-setup.js";
import { paysAfterSending } from "./working-order-context.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";
import { priceOrderLines } from "./working-order-pricing.js";
import { checkZones } from "./zone-access.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillMenuRoutes(app: Hono, deps: TillApiDeps, log: Logger): void {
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
        return {
          context: { ...context, dining: VENUE_SERVICE.diningStartOf(policy, takeawayVat) },
          zones: (await VENUE_SERVICE.listServiceZones(tx)).filter((zone) =>
            counters.some((counter) => counter.id === zone.id),
          ),
          ...(await VENUE_SERVICE.listZoneOffers(tx, context.zoneId)),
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
        return {
          context: { ...context, dining: VENUE_SERVICE.diningStartOf(policy, takeawayVat) },
          ...(await VENUE_SERVICE.listZoneOffers(tx, zoneId)),
        };
      });
      return c.json(result);
    }),
  );

  app.get("/api/menu-state", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const { device } = session;
      const asked = c.req.query("zoneId");
      const zoneId = asked === undefined ? undefined : requireUuidParam(asked, "ServiceZoneId");
      const { state, setupRead } = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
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
        const menuState = await VENUE_SERVICE.menuState(tx, zone, at);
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
        const mode =
          context?.serviceMode ??
          (zoneId === undefined
            ? "prepay"
            : (await VENUE_SERVICE.resolveZoneContext(tx, zoneId)).serviceMode);
        const unsentCount =
          order === undefined ? lines.length : (await unsentDishLines(tx, order.id)).length;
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
        const alreadySent = new Set<string>();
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
              sentAt: workingOrderLines.sentAt,
              ticketId: ticketItems.id,
            })
            .from(workingOrderLines)
            .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
            .leftJoin(products, eq(products.id, workingOrderLines.productId))
            .where(eq(workingOrderLines.workingOrderId, order.id));
          for (const row of rows) {
            if (row.customItemKey !== null && row.productId !== null)
              storedCustom.set(row.id, {
                name: row.name,
                productId: row.productId,
                makeAt: row.makeAt,
              });
            if (row.sentAt !== null || row.ticketId !== null) alreadySent.add(row.id);
          }
        }
        const active = lines.flatMap((line, index) =>
          line.workingOrderLineId !== undefined && alreadySent.has(line.workingOrderLineId)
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
        // A held order is priced as it is stored; a new one as the till will write it.
        const unwrittenBill = async () =>
          order === undefined &&
          zoneId !== undefined &&
          menuActive.some(({ line }) => line[SET_MENU_DRAFT_LINE] !== undefined)
            ? {
                partyId: null,
                dining: await VENUE_SERVICE.resolveOrderDining(tx, zoneId, requestedDining),
                serviceMode: mode,
              }
            : undefined;
        const priced =
          sends && menuActive.length > 0
            ? await priceOrderLines(
                tx,
                cfg,
                body.workingOrderId ?? newId(),
                menuActive.map(({ line }) => line),
                zoneId ?? undefined,
                undefined,
                "ignore",
                "none",
                undefined,
                await unwrittenBill(),
              )
            : null;
        const parents = priced?.lineRows.filter((line) => line.parentLineId === null) ?? [];
        let dining: Dining | undefined;
        // A new order holding lines always has a zone.
        const customDining = async () =>
          (dining ??=
            order?.dining ??
            (await VENUE_SERVICE.resolveOrderDining(tx, zoneId!, requestedDining)));
        const asked: DeadEndLine[] = [];
        if (sends) {
          let menuIndex = 0;
          for (const { line, key } of active) {
            const makeAt = line.makeAt ?? null;
            if (!isCustom(line)) {
              asked.push({
                key,
                productId: parents[menuIndex++]!.productId!,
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
              await customDining(),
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
        return {
          sends,
          deadEnds: sends ? await findDeadEnds(tx, zoneId ?? null, asked, at) : [],
          stations: await availableStations(tx, at),
        };
      });
      return c.json(answer);
    }),
  );
}
