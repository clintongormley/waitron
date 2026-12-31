import "./errors.js";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import {
  AppError,
  createLabelComparator,
  partyTablesName,
  type DeleteImpact,
  type DeleteImpactItem,
  type DeleteTarget,
} from "@waitron/shared";
import {
  devices,
  deviceProfiles,
  kitchenStations,
  orderDrafts,
  orderDraftLines,
  readOrderPlaces,
  parties,
  isReceiptPrinter,
  printers,
  products,
  removeIdFromJson,
  staffRoles,
  stationPrinterPairs,
  ticketItems,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import {
  clearStationDeleteSettings,
  readStationDeleteRouting,
  readStationDeleteSettings,
  type StationDeleteImpact,
} from "@waitron/venue-service";
import { bumpRevisionKeepingPayment } from "./working-order-edit-state.js";
import { kitchenWork } from "./kitchen-ticket-state.js";

function named(key: string, rows: DeleteTarget[]): DeleteImpactItem {
  const targets = [...new Map(rows.map((row) => [row.id, row])).values()];
  const compare = createLabelComparator();
  targets.sort((a, b) => compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { key, count: targets.length, targets };
}

async function stationDeleteRules(tx: Transaction, id: string) {
  const [station] = await tx
    .select({
      id: kitchenStations.id,
      name: kitchenStations.name,
      isDefault: kitchenStations.isDefault,
    })
    .from(kitchenStations)
    .where(and(eq(kitchenStations.id, id), eq(kitchenStations.active, true)));
  if (!station) throw new AppError("station.not_found", { stationId: id });
  const target = { id: station.id, name: station.name };
  const settings = await readStationDeleteSettings(tx, id);
  const preparation = await tx
    .select({
      id: workingOrders.id,
      orderNumber: workingOrders.orderNumber,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        eq(ticketItems.stationId, id),
        kitchenWork(),
        isNull(workingOrderLines.servedAt),
        or(isNull(ticketItems.firedAt), inArray(ticketItems.state, ["queued", "preparing"])),
      ),
    );
  const places = await readOrderPlaces(tx, [...new Set(preparation.map((row) => row.id))]);
  const unsent = await tx
    .select({
      id: workingOrderLines.id,
      orderId: workingOrders.id,
      customItemKey: products.customItemKey,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .leftJoin(products, eq(products.id, workingOrderLines.productId))
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      and(
        eq(workingOrders.status, "open"),
        eq(workingOrderLines.makeAtStationId, id),
        isNull(workingOrderLines.sentAt),
        isNull(ticketItems.id),
      ),
    );
  const drafts = await tx
    .select({ id: orderDraftLines.id, draftId: orderDrafts.id })
    .from(orderDraftLines)
    .innerJoin(orderDrafts, eq(orderDrafts.id, orderDraftLines.draftId))
    .innerJoin(parties, eq(parties.id, orderDrafts.partyId))
    .where(
      and(
        sql`exists (select 1 from working_orders draft_order where draft_order.party_id = ${parties.id})`,
        eq(orderDrafts.state, "open"),
        eq(orderDraftLines.makeAtStationId, id),
        isNull(orderDraftLines.customProductId),
      ),
    );
  const mappedPrinters = await tx
    .select({ id: printers.id, name: printers.name })
    .from(stationPrinterPairs)
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, stationPrinterPairs.printerId)))
    .where(eq(stationPrinterPairs.stationId, id));
  const madeHere = await tx
    .select({ id: devices.id, name: devices.label, active: devices.active })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(
      and(
        sql`exists (select 1 from json_each(${devices.madeHereStationIds}) where value = ${id})`,
        ne(deviceProfiles.formFactor, "kds"),
      ),
    );
  const refusals: StationDeleteImpact["refusals"] = [];
  if (station.isDefault)
    refusals.push({ code: "station.is_default", params: { stationId: id }, targets: [target] });
  if (settings.boundScreens.length)
    refusals.push({
      code: "station.screen_in_use",
      params: { stationId: id, count: settings.boundScreens.length },
      targets: settings.boundScreens,
    });
  if (preparation.length)
    refusals.push({
      code: "station.work_in_progress",
      params: { stationId: id, count: preparation.length },
      targets: named(
        "",
        preparation.map((row) => {
          const place = places.get(row.id)!;
          return {
            id: row.id,
            name:
              (place.names.length > 0 ? partyTablesName(place.names) : place.billName) ??
              `#${row.orderNumber}`,
          };
        }),
      ).targets,
    });
  const removes = [
    { key: "station_unsent_lines", count: unsent.length, targets: [] },
    { key: "station_draft_lines", count: drafts.length, targets: [] },
    named("station_printers", mappedPrinters),
    named(
      "station_made_here",
      madeHere.map(({ id, name, active }) => ({ id, name, ...(active ? {} : { deleted: true }) })),
    ),
    ...settings.removes,
  ].filter((row) => row.count > 0);
  const impact: DeleteImpact = { target, refusals, ends: [], removes };
  return { impact, unsent, drafts };
}

export async function readStationDeleteImpact(
  tx: Transaction,
  id: string,
  includeRoutes = true,
): Promise<StationDeleteImpact> {
  const { impact } = await stationDeleteRules(tx, id);
  if (
    !includeRoutes ||
    impact.refusals.length > 0 ||
    !impact.removes.some(
      (item) => item.key === "station_routing_cells" || item.key === "station_routing_periods",
    )
  )
    return impact;
  return { ...impact, routes: await readStationDeleteRouting(tx, id) };
}

export async function deleteStation(
  tx: Transaction,
  id: string,
  now = new Date(),
): Promise<DeleteImpact> {
  const { impact, unsent, drafts } = await stationDeleteRules(tx, id);
  const refusal = impact.refusals[0];
  if (refusal?.code === "station.is_default")
    throw new AppError("station.is_default", { stationId: id });
  if (refusal?.code === "station.screen_in_use")
    throw new AppError("station.screen_in_use", {
      stationId: id,
      count: Number(refusal.params.count),
    });
  if (refusal)
    throw new AppError("station.work_in_progress", {
      stationId: id,
      count: Number(refusal.params.count),
    });
  await clearStationDeleteSettings(tx, id);
  // A custom line keeps its station: cleared, it would mean Nowhere. `fireLines` routes it as
  // any dish while the station is inactive.
  const cleared = unsent.filter((row) => row.customItemKey === null);
  if (cleared.length) {
    await tx
      .update(workingOrderLines)
      .set({ makeAtStationId: null })
      .where(
        inArray(
          workingOrderLines.id,
          cleared.map((row) => row.id),
        ),
      );
    await bumpRevisionKeepingPayment(tx, [...new Set(cleared.map((row) => row.orderId))]);
  }
  if (drafts.length) {
    await tx
      .update(orderDraftLines)
      .set({ makeAtStationId: null })
      .where(
        inArray(
          orderDraftLines.id,
          drafts.map((row) => row.id),
        ),
      );
    await tx
      .update(orderDrafts)
      .set({ revision: sql`${orderDrafts.revision} + 1`, updatedAt: now.toISOString() })
      .where(inArray(orderDrafts.id, [...new Set(drafts.map((row) => row.draftId))]));
  }
  await tx.update(kitchenStations).set({ printerIds: [] }).where(eq(kitchenStations.id, id));
  await removeIdFromJson(tx, devices.madeHereStationIds, id);
  await removeIdFromJson(tx, staffRoles.worksInStationIds, id);
  await tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, id));
  return impact;
}
