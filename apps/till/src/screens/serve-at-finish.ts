import { codeMessage } from "../i18n/codes.js";
import { refusalOf } from "../state/bill-payment.js";
import type { FinishingTable } from "../state/bill-windows.js";
import { servableDishes, serveListed } from "../widgets/dish-format.js";
import type { FinishTableHost } from "./finish-table.js";

export function serveAtFinish(host: FinishTableHost, open: FinishingTable) {
  const party = host.orderParty;
  const orders = host.ordersToServe();
  if (
    !party ||
    !orders ||
    orders.revision !== open.partyRevision ||
    open.busy ||
    open.approval ||
    open.unconfirmed
  )
    return;
  const rows = [...orders.ungrouped, ...orders.groups.flatMap((group) => group.rows)];
  const released = new Set(servableDishes(rows, true).map((row) => row.lineId));
  const items = serveListed(open.dishes.filter((dish) => released.has(dish.lineId)));
  if (!items.length) return;
  const current = () =>
    host.finishingTable?.composition === open.composition && host.finishCurrent(open.composition);
  return async () => {
    if (!current() || host.finishingTable !== open || host.ordersToServe() !== orders) return;
    host.finishingTable = { ...open, busy: true, refusal: "" };
    try {
      const serve = host.serveRequest(items);
      await host.partyRequest(party, open.partyRevision, (command) => serve(party, command));
    } catch (error) {
      if (current()) host.finishingTable = { ...open, refusal: codeMessage(refusalOf(error).code) };
      return;
    }
    if (!current()) return;
    host.finishingTable = null;
    if (host.activeTabId !== undefined)
      await host.rereadAmounts(host.activeTabId, open.composition.visit);
    else await host.loadPartyBills();
  };
}
