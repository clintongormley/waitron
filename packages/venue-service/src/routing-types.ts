import type { StationColour } from "@waitron/shared";
import type { RouteTarget, RoutingRules, StationStatus, StationTiming } from "./routing.js";
import type { CalendarColour } from "./hours-types.js";

export type RoutingRow =
  | { kind: "all" }
  | { kind: "no_category" }
  | { kind: "category"; categoryId: string }
  | { kind: "product"; productId: string };

/** `zoneId: null` is Every zone. */
export type CellAddress = { row: RoutingRow; zoneId: string | null };

export const DEFAULT_ROUTE_ADDRESS = {
  row: { kind: "all" },
  zoneId: null,
} as const satisfies CellAddress;

export type RoutingCell = CellAddress & { target: RouteTarget };

/** `periodId`: the running period's line on that cell chose the target. */
export type RoutingDecision =
  { kind: "cell"; address: CellAddress; periodId?: string } | { kind: "default" };

export type SelectedCell = { target: RouteTarget | null; decidedBy: RoutingDecision | null };

export type RoutingSelectionRules = Pick<
  RoutingRules,
  "cells" | "parentOf" | "activeStationIds" | "defaultStationId" | "cellPeriods" | "zoneDepartment"
>;

export type GridProduct = { id: string; name: string; categoryId: string | null };

export type GridCategory = { id: string; name: string; parentId: string | null };

export type GridRow = {
  row: RoutingRow;
  name: string;
  path: string[];
  depth: number;
};

export interface StationTimes {
  stationId: string;
  status: StationStatus;
  today: StationTiming["today"];
  closedSendsTo: string | null;
}

/** What a cell sends work to while one period runs. */
export type PeriodLine = { periodId: string; target: RouteTarget };

/**
 * `target: null` clears the cell; No preparation is an explicit saved value. `periods` replaces
 * the cell's period lines; omitted, the stored lines stay.
 */
export type RoutingCellPreview = {
  kind: "cell";
  address: CellAddress;
  target: RouteTarget | null;
  periods?: readonly PeriodLine[];
};

export type RoutingChange =
  | RoutingCellPreview
  | {
      kind: "default";
      address: typeof DEFAULT_ROUTE_ADDRESS;
      target: Extract<RouteTarget, { kind: "station" }>;
    };

export interface RoutingMove {
  productId: string;
  productName: string;
  zoneId: string | null;
  zoneName: string | null;
  from: RouteTarget | null;
  to: RouteTarget | null;
  toNoReplacement: boolean;
  /** Present only on a variant's own move: the product it is a variant of. */
  variantOf?: { productId: string; productName: string };
  /** Present only on an extra's move: the dish that offers it. */
  dish?: { productId: string; productName: string };
  /** The periods during which the move happens; null: at any other time. */
  periodIds: string[] | null;
}

export interface ProductItemsRoutingPreview {
  zoneCount: number;
  moves: RoutingMove[];
  stations: { id: string; name: string }[];
  periods: { id: string; name: string; departmentName: string }[];
}

/** A period a routing line can name, with the products its menus reach, variants by parent. */
export interface RoutingPeriod {
  id: string;
  departmentId: string;
  departmentName: string;
  name: string;
  colour: CalendarColour;
  productIds: string[];
  departmentInactive?: true;
}

/**
 * `periods` is present only on a cell with period lines. `notOffered`: the line's period's menus
 * reach none of the row's active products.
 */
export type RoutingModelCell = RoutingCell & { periods?: (PeriodLine & { notOffered?: true })[] };

export interface RoutingModel {
  stationTimes: StationTimes[];
  todayEnds: { timeOfDay: string; tomorrow: boolean } | null;
  clockReadable: boolean;
  /** The grid lists active zones by name. */
  zones: { id: string; name: string; departmentId: string | null }[];
  categories: GridCategory[];
  /** Active top-level products; a disabled product's stored cells are left out of `cells` too. */
  products: GridProduct[];
  cells: readonly RoutingModelCell[];
  /** Each department's periods in the order its week first runs them; one never placed last. */
  periods: RoutingPeriod[];
  defaultStationId: string | null;
  stations: { id: string; name: string; active: boolean; colour: StationColour }[];
}

/** `canMakeDefault`: the session may use Make default (`venue.configure`). */
export type RoutingView = RoutingModel & { canMakeDefault: boolean };
