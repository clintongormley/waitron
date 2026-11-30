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
  const handheld = formFactor === "phone-portrait" || formFactor === "tablet-landscape";
  const visible = formFactor === "kds" ? [] : selected;
  const counterZoneIds = visible
    .filter((zone) => zone.serviceMode !== "table_tab")
    .map((zone) => zone.id);
  const floorZoneIds = visible
    .filter((zone) => zone.serviceMode === "table_tab")
    .map((zone) => zone.id);
  const chosenStart = visible.find((zone) => zone.id === selection.startingZoneId)?.id;
  const startingZoneId = handheld
    ? ((selection.saved ? chosenStart : undefined) ?? null)
    : (chosenStart ?? visible[0]?.id ?? null);
  return {
    counterZoneIds,
    floorZoneIds,
    startingZoneId,
    home:
      startingZoneId === null
        ? handheld && visible.length > 0
          ? "floor"
          : null
        : floorZoneIds.includes(startingZoneId)
          ? "floor"
          : "counter",
  };
}
