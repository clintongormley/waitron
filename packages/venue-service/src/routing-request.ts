import type { ProductItemsChange } from "@waitron/menu";
import { requireUuidParam, requireBodyUuid, requireNullableBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { isRecord, onlyKeys } from "./request-keys.js";
import type { RouteTarget } from "./routing.js";
import {
  DEFAULT_ROUTE_ADDRESS,
  type CellAddress,
  type PeriodLine,
  type RoutingCellPreview,
  type RoutingChange,
} from "./routing-types.js";

const ADDRESS_ROW_KEYS = {
  all: ["kind"],
  category: ["kind", "categoryId"],
  product: ["kind", "productId"],
  no_category: ["kind"],
};

function hasExactly(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  return present.length === keys.length && keys.every((key) => key in value);
}

function requireCellAddress(value: unknown): CellAddress {
  const invalid = () => new AppError("management.request_invalid", { field: "address" });
  if (!isRecord(value) || !hasExactly(value, ["row", "zoneId"])) throw invalid();
  const { row } = value;
  if (!isRecord(row) || !Object.hasOwn(ADDRESS_ROW_KEYS, row.kind as string)) throw invalid();
  const kind = row.kind as keyof typeof ADDRESS_ROW_KEYS;
  if (!hasExactly(row, ADDRESS_ROW_KEYS[kind])) throw invalid();
  const zoneId = requireNullableBodyUuid(value.zoneId, "address");
  if (kind === "all") {
    if (zoneId === null) throw invalid();
    return { row: { kind }, zoneId };
  }
  if (kind === "no_category") return { row: { kind }, zoneId };
  if (kind === "category")
    return { row: { kind, categoryId: requireBodyUuid(row.categoryId, "address") }, zoneId };
  return { row: { kind, productId: requireBodyUuid(row.productId, "address") }, zoneId };
}

function requireRouteTarget(target: unknown, field: string): RouteTarget {
  if (isRecord(target)) {
    if (target.kind === "no_preparation" && hasExactly(target, ["kind"]))
      return { kind: "no_preparation" };
    if (target.kind === "station" && hasExactly(target, ["kind", "stationId"]))
      return { kind: "station", stationId: requireBodyUuid(target.stationId, field) };
  }
  throw new AppError("management.request_invalid", { field });
}

function requireCellTarget(body: Record<string, unknown>): RouteTarget | null {
  if (!Object.hasOwn(body, "target"))
    throw new AppError("management.request_invalid", { field: "target" });
  return body.target === null ? null : requireRouteTarget(body.target, "target");
}

/** A cell being cleared takes no period lines, not even an empty list. */
function requireCellPeriods(
  body: Record<string, unknown>,
  target: RouteTarget | null,
): PeriodLine[] | undefined {
  if (!Object.hasOwn(body, "periods")) return undefined;
  const invalid = () => new AppError("management.request_invalid", { field: "periods" });
  const { periods } = body;
  if (target === null || !Array.isArray(periods)) throw invalid();
  return periods.map((line: unknown) => {
    if (!isRecord(line) || !hasExactly(line, ["periodId", "target"])) throw invalid();
    return {
      periodId: requireBodyUuid(line.periodId, "periods"),
      target: requireRouteTarget(line.target, "periods"),
    };
  });
}

export function requireCellChange(body: Record<string, unknown>): Omit<RoutingCellPreview, "kind"> {
  const address = requireCellAddress(body.address);
  const target = requireCellTarget(body);
  const periods = requireCellPeriods(body, target);
  return { address, target, ...(periods === undefined ? {} : { periods }) };
}

export function requireProductItemsChange(body: Record<string, unknown>): ProductItemsChange {
  const invalid = (field: string) => new AppError("management.request_invalid", { field });
  if (body.kind !== "move") throw invalid("kind");
  onlyKeys(body, ["kind", "selection", "to"]);
  if (!isRecord(body.selection) || !hasExactly(body.selection, ["productIds", "categoryIds"]))
    throw invalid("selection");
  const ids = (field: string): string[] => {
    const value = (body.selection as Record<string, unknown>)[field];
    if (!Array.isArray(value)) throw invalid(field);
    const result = value.map((id) => requireBodyUuid(id, field));
    if (new Set(result).size !== result.length) throw invalid(field);
    return result;
  };
  const selection = { productIds: ids("productIds"), categoryIds: ids("categoryIds") };
  return { kind: "move", selection, to: requireNullableBodyUuid(body.to, "to") };
}

export function requirePreviewChange(body: Record<string, unknown>): RoutingChange {
  if (body.kind === "default") {
    onlyKeys(body, ["kind", "target"]);
    const target = requireRouteTarget(body.target, "target");
    if (target.kind !== "station")
      throw new AppError("management.request_invalid", { field: "target" });
    return { kind: "default", address: DEFAULT_ROUTE_ADDRESS, target };
  }
  if (body.kind !== "cell") throw new AppError("management.request_invalid", { field: "kind" });
  onlyKeys(body, ["kind", "address", "target", "periods"]);
  return { kind: "cell", ...requireCellChange(body) };
}

export function requireZoneMenu(pair: string) {
  const separator = pair.indexOf(":");
  return {
    zoneId: requireUuidParam(pair.slice(0, separator), "ZoneId"),
    menuId: requireUuidParam(pair.slice(separator + 1), "MenuId"),
  };
}
