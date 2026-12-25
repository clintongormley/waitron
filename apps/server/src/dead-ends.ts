import { and, eq, inArray } from "drizzle-orm";
import { kitchenStations, products } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { unitCode, type StaffUnit } from "./staff-unit-names.js";

export interface DeadEnd extends Readonly<Partial<StaffUnit>> {
  readonly key: string;
  readonly name: string;
  readonly quantity: string;
  readonly stationId: string;
  readonly stationName: string;
  readonly why: "closed" | "switched_off";
}

export interface DeadEndAnswer {
  readonly sends: boolean;
  readonly deadEnds: readonly DeadEnd[];
  readonly stations: readonly { id: string; name: string; open: boolean }[];
  readonly revision?: number;
}

/** Refuses `route.station_inactive`, naming the first of the stations that is missing, or
 * switched off when only `active` ones are accepted; one query however many are named. */
export async function requireMakeAtStation(
  tx: Transaction,
  stationIds: string | readonly string[],
  accepts: "active" | "existing" = "active",
): Promise<void> {
  const named = [...new Set(typeof stationIds === "string" ? [stationIds] : stationIds)];
  if (named.length === 0) return;
  const found = await tx
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(
      accepts === "active"
        ? and(inArray(kitchenStations.id, named), eq(kitchenStations.active, true))
        : inArray(kitchenStations.id, named),
    );
  const kept = new Set(found.map((station) => station.id));
  const missing = named.find((stationId) => !kept.has(stationId));
  if (missing !== undefined) throw new AppError("route.station_inactive", { stationId: missing });
}

export async function availableStations(
  tx: Transaction,
  at: Date,
): Promise<DeadEndAnswer["stations"]> {
  const states = await VENUE_SERVICE.stationStates(tx, at);
  return [...states].flatMap(([id, state]) =>
    state.active ? [{ id, name: state.name, open: state.open }] : [],
  );
}

export interface DeadEndLine extends Partial<StaffUnit> {
  key: string;
  /** Absent for a new custom item. */
  productId?: string;
  quantity: string;
  makeAt: string | null;
  /** A custom item's typed name, in place of its hidden product's. */
  name?: string;
}

/**
 * A custom line as the kitchen check asks about it: sent Nowhere, it reaches no station and is
 * left out.
 */
export function customDeadEndLine(line: DeadEndLine): DeadEndLine[] {
  return line.makeAt === null ? [] : [line];
}

/**
 * The lines whose station has no open replacement. A line with no product id routes as a product
 * with no category and no routing row of its own, as every hidden product behind a custom item
 * does: none has a category, and a routing cell cannot name one.
 */
export async function findDeadEnds(
  tx: Transaction,
  zoneId: string | null,
  lines: readonly DeadEndLine[],
  at: Date,
): Promise<readonly DeadEnd[]> {
  if (lines.length === 0) return [];
  const routing = await VENUE_SERVICE.routingAt(tx, at);
  const states = await routing.stations();
  const routed = lines.filter((line) => !states.get(line.makeAt ?? "")?.active);
  if (routed.length === 0) return [];
  const productIds = [
    ...new Set(routed.flatMap((line) => (line.productId === undefined ? [] : [line.productId]))),
  ];
  const productsById = new Map(
    (productIds.length === 0
      ? []
      : await tx
          .select({ id: products.id, name: products.name })
          .from(products)
          .where(inArray(products.id, productIds))
    ).map((row) => [row.id, row]),
  );
  const outcomes = await routing.makers(zoneId, productIds);
  const uncategorised = routed.some((line) => line.productId === undefined)
    ? await routing.uncategorisedMaker(zoneId)
    : undefined;
  return routed.flatMap((line) => {
    const outcome = line.productId === undefined ? uncategorised : outcomes.get(line.productId);
    if (outcome?.kind !== "no_replacement") return [];
    const station = states.get(outcome.stationId);
    if (station === undefined) return [];
    const product = line.productId === undefined ? undefined : productsById.get(line.productId);
    return [
      {
        key: line.key,
        name: line.name ?? product?.name ?? "",
        quantity: line.quantity,
        ...(line.unitName && { unitName: line.unitName, ...unitCode(line.hardwareUnit) }),
        stationId: outcome.stationId,
        stationName: station.name,
        why: station.active ? ("closed" as const) : ("switched_off" as const),
      },
    ];
  });
}
