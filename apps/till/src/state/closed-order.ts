import type { MenuState } from "../api/client.js";

export function chosenWhileClosed(
  service: MenuState["service"] | null,
  menu: { id: string; closedOrderKey?: string },
): boolean {
  const choice = service?.closedOrder;
  return (
    !!choice &&
    !!service?.zoneOpen &&
    !service.open &&
    choice.occurrenceKey === menu.closedOrderKey &&
    choice.menuIds.includes(menu.id)
  );
}
