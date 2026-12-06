import type { LateSend } from "../api/drafts-api.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { TillMenuOffer } from "../api/menu-api.js";
import { setMenuDishKey, type LastOrders } from "./last-orders.js";
import type { OrderLine } from "./working-order.js";

/** When a station stopped taking a dish by its own last orders: the box's instant, in ms, and the
 * venue's time zone to show it in, as the till's own may differ. */
export interface StationStop {
  at: number;
  timeZone: string;
}

export interface EndedPeriod {
  menuId: string;
  periodName: string;
  /** The station that has stopped taking the dish, when the last orders read marked it, with its
   * id and, when the dish stopped by that station's own last orders, when. */
  station?: string;
  stationId?: string;
  stopped?: StationStop;
}

export interface LateSendIndex {
  byId: ReadonlyMap<string, TillMenuOffer>;
  live: readonly TillMenuOffer[];
  selectable: ReadonlySet<string>;
  /** Menu id to the name of its period that ended earlier the same business day. */
  ended: ReadonlyMap<string, string>;
}

export function endedPeriodOf(
  line: OrderLine,
  index: LateSendIndex,
  lastOrders?: LastOrders,
  at?: number,
): EndedPeriod | undefined {
  if (line.workingOrderLineId !== undefined) return undefined;
  if (line.setMenuId !== undefined) {
    const { menuVersionId, menuItemId } = line.product;
    return menuVersionId === undefined || menuItemId === undefined
      ? undefined
      : lastOrders?.stoppedMark(setMenuDishKey(menuVersionId, menuItemId), at);
  }
  if (lastOrders?.dish(line.product.menuItemId) !== undefined)
    return lastOrders.stoppedMark(line.product.menuItemId, at);
  const offer = index.byId.get(line.product.menuItemId ?? "");
  if (offer === undefined || index.selectable.has(offer.menuId)) return undefined;
  const periodName = index.ended.get(offer.menuId);
  if (periodName === undefined) return undefined;
  const variantId = line.product.variantId;
  const soldNow = index.live.some(
    (other) =>
      index.selectable.has(other.menuId) &&
      other.productId === offer.productId &&
      other.ordering !== "not_sold_separately" &&
      (variantId === undefined || other.variants.some((variant) => variant.id === variantId)),
  );
  return soldNow ? undefined : { menuId: offer.menuId, periodName };
}

/** What a `menu_period.ended` refusal names: the ended menus, and the late dishes by offer id —
 * and, on a send of stored dishes, the stored lines they are on. `timeZone`: the venue's, to show
 * a station's stop in. */
export interface LateSendRefusal {
  menus: readonly [EndedPeriod, ...EndedPeriod[]];
  menuItemIds: string[];
  workingOrderLineIds?: string[];
  stations?: RefusedStation[];
  timeZone: string;
}

/** A station a refusal asks; `stationId` null: dishes no station makes, named by their period.
 * `stoppedAt`: an ISO instant, null when unknown. `workingOrderLineIds`: on a send of stored
 * dishes, the stored lines it asks. */
export interface RefusedStation {
  stationId: string | null;
  name: string;
  stoppedAt: string | null;
  menuItemIds: string[];
  workingOrderLineIds?: string[];
}

const textOrNull = (value: unknown) => value === null || typeof value === "string";

function isRefusedStation(value: unknown): value is RefusedStation {
  return (
    isRecord(value) &&
    textOrNull(value.stationId) &&
    typeof value.name === "string" &&
    textOrNull(value.stoppedAt) &&
    isTextList(value.menuItemIds) &&
    (value.workingOrderLineIds === undefined || isTextList(value.workingOrderLineIds))
  );
}

export interface ClosedZoneQuestion {
  zoneId: string;
  closedZoneName: string;
  closesAt: string;
  lateSend?: LateSendRefusal;
}

export function closedZoneQuestionOf(error: unknown): ClosedZoneQuestion | undefined {
  if (!isRecord(error) || error.code !== "service_zone.closed") return undefined;
  const { zoneId, closedZoneName, closesAt, lateSend } = error;
  if (
    typeof zoneId !== "string" ||
    typeof closedZoneName !== "string" ||
    typeof closesAt !== "string"
  )
    return undefined;
  return {
    zoneId,
    closedZoneName,
    closesAt,
    lateSend: isRecord(lateSend) ? lateSendParams(lateSend, "closedMenuPeriodName") : undefined,
  };
}

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isEndedPeriod(value: unknown): value is EndedPeriod {
  return (
    isRecord(value) && typeof value.menuId === "string" && typeof value.periodName === "string"
  );
}

/** The params of a `menu_period.ended` refusal, or undefined when it is another error or they are unusable. */
export function lateSendRefusalOf(error: unknown): LateSendRefusal | undefined {
  if (!isRecord(error) || error.code !== "menu_period.ended") return undefined;
  return lateSendParams(error);
}

function lateSendParams(
  params: Record<string, unknown>,
  nameKey: "periodName" | "closedMenuPeriodName" = "periodName",
): LateSendRefusal | undefined {
  const { menus, menuItemIds, workingOrderLineIds, stations, timeZone } = params;
  if (typeof timeZone !== "string") return undefined;
  if (!Array.isArray(menus) || !menus.every(isRecord)) return undefined;
  const periods = menus.map((menu) => ({ menuId: menu.menuId, periodName: menu[nameKey] }));
  if (!periods.every(isEndedPeriod)) return undefined;
  if (!isTextList(menuItemIds)) return undefined;
  if (workingOrderLineIds !== undefined && !isTextList(workingOrderLineIds)) return undefined;
  const [head, ...tail] = periods;
  if (head === undefined) return undefined;
  return {
    menus: [head, ...tail],
    menuItemIds: [...menuItemIds],
    ...(workingOrderLineIds === undefined ? {} : { workingOrderLineIds: [...workingOrderLineIds] }),
    ...(Array.isArray(stations) && stations.every(isRefusedStation)
      ? {
          stations: stations.map((station) => ({
            ...station,
            menuItemIds: [...station.menuItemIds],
            ...(station.workingOrderLineIds === undefined
              ? {}
              : { workingOrderLineIds: [...station.workingOrderLineIds] }),
          })),
        }
      : {}),
    timeZone,
  };
}

/**
 * The request's lines the refusal names: its new lines, and the stored lines in `extrasAddedTo` (by
 * `workingOrderLineId`), those it adds extras to. Any other stored line is left out: it can share an
 * offer id with a fresh late dish.
 */
export function refusedLines<T extends OrderLine>(
  lines: readonly T[],
  refusal: Pick<LateSendRefusal, "menuItemIds">,
  extrasAddedTo: ReadonlySet<string> = new Set(),
): T[] {
  const ids = new Set<string | undefined>(refusal.menuItemIds);
  return lines.filter(
    (line) =>
      (line.workingOrderLineId === undefined || extrasAddedTo.has(line.workingOrderLineId)) &&
      ids.has(line.product.menuItemId),
  );
}

/** What the late-send window shows for a refusal: the request's lines it names, and its menus. */
export interface LateSendAsked {
  listed: OrderLine[];
  periods: LateSendRefusal["menus"];
  stations?: RefusedStation[];
  timeZone: string;
}

const stationsOf = ({ stations, timeZone }: LateSendRefusal) =>
  stations === undefined ? { timeZone } : { stations, timeZone };

/** Undefined when the refusal carries no usable params or names none of `lines`. */
export function lateSendAsked(
  error: unknown,
  lines: readonly OrderLine[],
  extrasAddedTo?: ReadonlySet<string>,
): LateSendAsked | undefined {
  const refusal = lateSendRefusalOf(error);
  if (refusal === undefined) return undefined;
  const listed = refusedLines(lines, refusal, extrasAddedTo);
  return listed.length === 0
    ? undefined
    : { listed, periods: refusal.menus, ...stationsOf(refusal) };
}

/**
 * For a refusal naming stored lines (a Place's): the lines it names by id; when the basket holds
 * none of those ids (lines saved without the till learning their ids), the lines carrying a refused
 * offer id; and when none carry one either, no lines, so the window names the period alone.
 * Undefined for a refusal naming no stored line.
 */
export function storedLateSendAsked(
  error: unknown,
  lines: readonly OrderLine[],
): LateSendAsked | undefined {
  return storedLinesAsked(
    error,
    lines,
    (line) => line.workingOrderLineId,
    (line) => line.product.menuItemId,
  );
}

/** {@link storedLateSendAsked} over any stored line, read through `idOf` and `offerOf`. */
function storedLinesAsked<L>(
  error: unknown,
  lines: readonly L[],
  idOf: (line: L) => string | undefined,
  offerOf: (line: L) => string | null | undefined,
): (Omit<LateSendAsked, "listed"> & { listed: L[] }) | undefined {
  const refusal = lateSendRefusalOf(error);
  if (refusal?.workingOrderLineIds === undefined) return undefined;
  const ids = new Set<string | undefined>(refusal.workingOrderLineIds);
  const byId = lines.filter((line) => ids.has(idOf(line)));
  const offers = new Set<string | null | undefined>(refusal.menuItemIds);
  const listed = byId.length > 0 ? byId : lines.filter((line) => offers.has(offerOf(line)));
  return { listed, periods: refusal.menus, ...stationsOf(refusal) };
}

/** `lateSend` without its manager's PIN. */
export function withoutOverride({ menuIds, stationIds }: LateSend): LateSend {
  return stationIds === undefined ? { menuIds } : { menuIds, stationIds };
}

/**
 * `agreed` with the menus and stations `sent` already agreed for the same send, so a retry after the
 * box names another station still covers the stations the till's own marks asked. A manager's PIN
 * is `agreed`'s alone: it approved that agreement. When `agreed` names no station, neither does the
 * result.
 */
export function joinedAgreement(
  sent: LateSend | undefined,
  agreed: LateSend | undefined,
): LateSend | undefined {
  if (sent === undefined || agreed === undefined) return agreed ?? sent;
  const { stationIds, ...rest } = agreed;
  return {
    ...rest,
    menuIds: [...new Set([...sent.menuIds, ...agreed.menuIds])],
    ...(stationIds === undefined
      ? {}
      : { stationIds: [...new Set([...(sent.stationIds ?? []), ...stationIds])] }),
  };
}

export function endedPeriodEquals(a: EndedPeriod | undefined, b: EndedPeriod | undefined): boolean {
  return (
    a?.menuId === b?.menuId &&
    a?.periodName === b?.periodName &&
    a?.station === b?.station &&
    a?.stationId === b?.stationId &&
    a?.stopped?.at === b?.stopped?.at &&
    a?.stopped?.timeZone === b?.stopped?.timeZone
  );
}

/** A send refused because confirming it needs a manager's PIN. */
export function isLateSendManagerRefusal(error: unknown): boolean {
  return (
    isRecord(error) &&
    error.code === "authorization.not_permitted" &&
    error.permission === "venue.configure"
  );
}

/** Refusals of an approver's PIN, which the PIN prompt shows. */
export const APPROVER_REFUSALS = new Set(["pin.invalid", "pin.throttled"]);

export interface LateSendApprovalAsked {
  lateSend: LateSend;
  pinError: ApproverRefusal | undefined;
}

/** A refusal of a request that carried `lateSend` asking for a manager's PIN, with the PIN's own
 * refusal to show in the dialog when the request carried one. */
export function lateSendApprovalAsked(
  error: unknown,
  lateSend: LateSend | undefined,
): LateSendApprovalAsked | undefined {
  if (lateSend === undefined) return undefined;
  const { override } = lateSend;
  if (isLateSendManagerRefusal(error))
    return {
      lateSend,
      pinError:
        override === undefined
          ? undefined
          : { code: "authorization.not_permitted", personId: override.personId },
    };
  if (override === undefined) return undefined;
  const pinError = approverRefusal(error, override.personId);
  return APPROVER_REFUSALS.has(pinError.code) ? { lateSend, pinError } : undefined;
}
