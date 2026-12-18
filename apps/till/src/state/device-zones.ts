import type { DeviceZoneSelection } from "@waitron/venue-service";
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
