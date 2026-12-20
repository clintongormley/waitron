import { homeScreenFor, resolveBuiltInScreen, type BuiltInScreen } from "../built-in-screens.js";
import type { DeviceZoneSelection } from "@waitron/venue-service";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { FormFactor } from "../layout.js";

export function deviceZoneNavigation(
  formFactor: FormFactor,
  selection: DeviceZoneSelection,
): {
  counterZoneIds: readonly string[];
  floorZoneIds: readonly string[];
  startingZoneId: string | null;
  home: "counter" | "floor" | null;
} {
  const selected = selection.zones.filter((zone) => selection.selectedZoneIds.includes(zone.id));
  const visible = formFactor === "kds" ? [] : selected;
  const counterZoneIds = visible
    .filter((zone) => zone.serviceMode !== "table_tab")
    .map((zone) => zone.id);
  const floorZoneIds = visible
    .filter((zone) => zone.serviceMode === "table_tab")
    .map((zone) => zone.id);
  const namedStart =
    selection.startingZoneFrom === null
      ? undefined
      : visible.find((zone) => zone.id === selection.startingZoneId)?.id;
  const startingZoneId = namedStart ?? (floorZoneIds.length === 0 ? counterZoneIds[0] : undefined);
  const home =
    startingZoneId === undefined
      ? floorZoneIds.length > 0
        ? "floor"
        : null
      : floorZoneIds.includes(startingZoneId)
        ? "floor"
        : "counter";
  return { counterZoneIds, floorZoneIds, startingZoneId: startingZoneId ?? null, home };
}

export function zonesForIds(
  selection: DeviceZoneSelection | null,
  ids: readonly string[] | undefined,
) {
  return selection?.zones.filter(({ id }) => ids?.includes(id));
}

type Navigation = ReturnType<typeof navigationFor>;

export function navigationFor(
  formFactor: FormFactor | undefined,
  selection: DeviceZoneSelection | null,
) {
  return formFactor === undefined || selection === null
    ? null
    : {
        ...deviceZoneNavigation(formFactor, selection),
        firstSelected: selection.selectedZoneIds[0],
      };
}

export function counters(selection: DeviceZoneSelection | null, navigation: Navigation) {
  return zonesForIds(selection, navigation?.counterZoneIds) ?? [];
}

export function newOrderZone(navigation: Navigation) {
  if (!navigation) return;
  const { counterZoneIds, startingZoneId, floorZoneIds } = navigation;
  if (counterZoneIds.length === 1) return counterZoneIds[0];
  if (startingZoneId) return startingZoneId;
  const first = navigation.firstSelected;
  return first && (floorZoneIds.includes(first) || counterZoneIds.includes(first))
    ? first
    : floorZoneIds[0];
}

export function roomParks(navigation: Navigation, held: HeldOrderSummary[], basket: string) {
  return held.flatMap((order) =>
    order.unplaced &&
    order.id !== basket &&
    order.zoneId &&
    navigation?.floorZoneIds.includes(order.zoneId)
      ? [{ order, zoneId: order.zoneId }]
      : [],
  );
}

export function canOpenBasket(
  navigation: Navigation,
  zoneId: string,
  order: Event | "new" | undefined,
  held: HeldOrderSummary[],
  basket: string,
  resume: boolean,
) {
  if (resume && navigation?.floorZoneIds.includes(zoneId)) return true;
  if (navigation?.counterZoneIds.includes(zoneId)) return true;
  if (order === "new") return newOrderZone(navigation) === zoneId;
  return (
    order instanceof CustomEvent &&
    roomParks(navigation, held, basket).some(
      (park) => park.zoneId === zoneId && park.order.id === order.detail.id,
    )
  );
}

export function deviceScreen(
  formFactor: FormFactor | undefined,
  navigation: Navigation,
  counter: string,
  requested: string | null,
  floorAllZones: boolean,
  unplaced: boolean,
): BuiltInScreen | undefined {
  if (formFactor === undefined) return undefined;
  const home =
    formFactor === "kds" || (navigation === null && formFactor === "phone-portrait")
      ? homeScreenFor(formFactor)
      : (navigation?.home ?? undefined);
  if (requested === null) return home;
  if (requested === "counter" && unplaced && navigation?.floorZoneIds.includes(counter))
    return "counter";
  if (formFactor === "phone-portrait") {
    if (requested === "counter")
      return navigation?.counterZoneIds.includes(counter) ? "counter" : "floor";
    return resolveBuiltInScreen(formFactor, requested);
  }
  if (formFactor !== "till") return resolveBuiltInScreen(formFactor, requested);
  if (requested === "counter" && navigation?.counterZoneIds.length) return "counter";
  if (requested === "floor" && (navigation?.floorZoneIds.length || floorAllZones)) return "floor";
  return home;
}
