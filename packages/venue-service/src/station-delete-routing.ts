import { staffPresentationName } from "@waitron/menu";
import { cellKey, folderAncestors, targetKey, type RouteTarget } from "./routing.js";
import type { RoutingDecision, RoutingMove, RoutingRow } from "./routing-types.js";

export type StationDeleteRoute = {
  names: string[];
  zones: string[];
  periods: string[];
  fromOtherStation: boolean;
  destination: { kind: "station"; name: string } | { kind: "no_preparation" } | null;
  source:
    | { kind: "default" }
    | { kind: "disabled"; name: string }
    | { kind: RoutingRow["kind"]; name?: string; zone: string | null }
    | null;
};

type NamedRow = { id: string; name: string };
type Product = NamedRow & { categoryId: string | null; parentName: string | null };
type DeleteRouteDecision = RoutingDecision | { kind: "disabled"; stationId: string };

export function groupStationDeleteRoutes({
  stationId,
  moves,
  products,
  folders,
  stations,
  periods,
  zones,
  source,
}: {
  stationId: string;
  moves: RoutingMove[];
  products: Product[];
  folders: (NamedRow & { parentId: string | null })[];
  stations: NamedRow[];
  periods: NamedRow[];
  zones: NamedRow[];
  source: (move: RoutingMove, periodId: string | null) => DeleteRouteDecision | null;
}): StationDeleteRoute[] {
  const namesOf = (rows: NamedRow[]) => new Map(rows.map(({ id, name }) => [id, name]));
  const categoryNames = namesOf(folders);
  const stationNames = namesOf(stations);
  const periodNames = namesOf(periods);
  const zoneNames = namesOf(zones);
  const byId = new Map(products.map((product) => [product.id, product]));
  const parentOf = new Map(folders.map(({ id, parentId }) => [id, parentId]));
  const lineage = new Map<string, string[]>();
  const categorySize = new Map<string, number>();
  for (const product of products) {
    const ancestors = folderAncestors(parentOf, product.categoryId).reverse();
    lineage.set(product.id, ancestors);
    for (const id of ancestors) categorySize.set(id, (categorySize.get(id) ?? 0) + 1);
  }
  const outcome = (move: RoutingMove, periodId: string | null, productId = move.productId) =>
    JSON.stringify([productId, move.zoneId, periodId, targetKey(move.from), targetKey(move.to)]);
  const dishMoves = new Set(
    moves.flatMap((move) =>
      move.dish ? [] : (move.periodIds ?? [null]).map((periodId) => outcome(move, periodId)),
    ),
  );
  const groups = new Map<
    string,
    { route: StationDeleteRoute; dishIds: Map<string, boolean>; extras: Set<string> }
  >();
  for (const move of moves)
    for (const periodId of move.periodIds ?? [null]) {
      const parent = move.variantOf ?? move.dish;
      const followsParent =
        parent !== undefined && dishMoves.has(outcome(move, periodId, parent.productId));
      if (move.dish && followsParent) continue;
      const decision = source(move, periodId);
      const sourceKey =
        decision?.kind === "cell"
          ? cellKey(decision.address)
          : decision?.kind === "disabled"
            ? `disabled:${decision.stationId}`
            : decision?.kind;
      const fromOtherStation = move.from?.kind !== "station" || move.from.stationId !== stationId;
      const key = JSON.stringify([
        move.zoneId,
        periodId,
        targetKey(move.to),
        sourceKey,
        fromOtherStation,
      ]);
      let group = groups.get(key);
      if (group === undefined) {
        const label = (target: RouteTarget | null): StationDeleteRoute["destination"] =>
          target?.kind === "station"
            ? { kind: "station", name: stationNames.get(target.stationId)! }
            : target;
        let sourceLabel: StationDeleteRoute["source"] =
          decision?.kind === "default" ? decision : null;
        if (decision?.kind === "disabled") {
          sourceLabel = { kind: "disabled", name: stationNames.get(decision.stationId)! };
        } else if (decision?.kind === "cell") {
          const { row, zoneId } = decision.address;
          const name =
            row.kind === "category"
              ? categoryNames.get(row.categoryId)
              : row.kind === "product"
                ? byId.get(row.productId)?.name
                : undefined;
          sourceLabel = { kind: row.kind, name, zone: zoneNames.get(zoneId ?? "") ?? null };
        }
        group = {
          route: {
            names: [],
            zones: move.zoneName === null ? [] : [move.zoneName],
            periods: periodId === null ? [] : [periodNames.get(periodId)!],
            fromOtherStation,
            destination: label(move.to),
            source: sourceLabel,
          },
          dishIds: new Map(),
          extras: new Set(),
        };
        groups.set(key, group);
      }
      if (move.dish) group.extras.add(`${move.dish.productName} (${move.productName})`);
      else group.dishIds.set(move.productId, followsParent);
    }
  const byRoute = new Map<string, StationDeleteRoute>();
  for (const { route, dishIds, extras } of groups.values()) {
    const movedSize = new Map<string, number>();
    for (const id of dishIds.keys())
      for (const category of lineage.get(id)!)
        movedSize.set(category, (movedSize.get(category) ?? 0) + 1);
    for (const [id, followsParent] of dishIds) {
      const product = byId.get(id)!;
      const category = lineage.get(id)!.find((id) => movedSize.get(id) === categorySize.get(id));
      if (category !== undefined) {
        extras.add(categoryNames.get(category)!);
      } else if (!followsParent)
        extras.add(
          product.parentName === null
            ? product.name
            : staffPresentationName({ name: product.parentName, variantName: product.name }),
        );
    }
    route.names = [...extras].sort((a, b) => a.localeCompare(b));
    const key = JSON.stringify({ ...route, zones: [] });
    const match = byRoute.get(key);
    if (match === undefined) byRoute.set(key, route);
    else for (const zone of route.zones) if (!match.zones.includes(zone)) match.zones.push(zone);
  }
  return [...byRoute.values()].map((route) =>
    route.zones.length === zones.length ? { ...route, zones: [] } : route,
  );
}
