import { html, type TemplateResult } from "lit";
import { heldOrdersOutsideBasket } from "../state/counter-zone-summaries.js";
import "./till-counter-floor.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

export function counterFloorView(
  screen: TillCounterScreen,
  onNewOrder: () => void,
): TemplateResult {
  return html`<till-counter-floor
    .api=${screen.api}
    .zoneName=${screen.zoneName}
    .zoneId=${screen.selectedServiceZoneId}
    .live=${screen.live}
    .refresh=${screen.refreshFloorOrders}
    .parked=${heldOrdersOutsideBasket(screen.heldOrders, screen.store.id)}
    .tables=${screen.tables}
    .zones=${screen.zones}
    .waiting=${screen.counterWaiting}
    .incomingTransfers=${screen.incomingTransfers}
    .ordersUnreachable=${screen.ordersUnreachable}
    .ordersUnread=${screen.ordersUnread}
    .ordersReadFailed=${screen.ordersReadFailed}
    .canEditKitchenNote=${screen.canEditKitchenNote}
    .canMoveStation=${screen.canMoveStation}
    @counter-new-order=${onNewOrder}
  ></till-counter-floor>`;
}
