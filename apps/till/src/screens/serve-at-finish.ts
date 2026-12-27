import { isNetworkFailure } from "../api/client.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import { codeMessage } from "../i18n/codes.js";
import { refusalOf } from "../state/bill-payment.js";
import type { FinishingTable } from "../state/bill-windows.js";
import { servableDishes, serveListed } from "../widgets/dish-format.js";
import type { FinishTableHost } from "./finish-table.js";

export function serveAtFinish(
  host: FinishTableHost,
  open: FinishingTable,
  changed: (error: unknown) => Promise<void>,
) {
  const party = host.orderParty;
  const orders = host.ordersToServe();
  if (!party || !orders || orders.revision !== open.partyRevision || open.approval) return;
  const rows = [
    ...orders.ungrouped.filter((row) => row.released || row.sentAt || row.kitchen),
    ...orders.groups.flatMap((group) => group.rows),
  ];
  const released = new Set(servableDishes(rows, true).map((row) => row.lineId));
  const items = serveListed(open.dishes.filter((dish) => released.has(dish.lineId)));
  const service = new Map(rows.map((row) => [row.lineId, row.released]));
  if (!items.length) return { service };
  const current = () =>
    host.finishingTable?.composition === open.composition && host.finishCurrent(open.composition);
  const serveSent = async () => {
    if (open.busy || open.unconfirmed) return;
    if (!current() || host.finishingTable !== open || host.ordersToServe() !== orders) return;
    host.finishingTable = { ...open, busy: true, serving: true, refusal: "" };
    try {
      const serve = host.serveRequest(items);
      await host.partyRequest(party, open.partyRevision, (command) => serve(party, command));
    } catch (error) {
      if (
        isNetworkFailure(error) ||
        isPartyOutOfDate(error) ||
        refusalOf(error).code === "party.not_open"
      )
        return changed(error);
      if (current()) host.finishingTable = { ...open, refusal: codeMessage(refusalOf(error).code) };
      return;
    }
    if (!current()) return;
    host.finishingTable = null;
    if (host.activeTabId !== undefined)
      await host.rereadAmounts(host.activeTabId, open.composition.visit);
    else await host.loadPartyBills();
  };
  return { service, serveSent };
}
