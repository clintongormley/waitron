import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { formatDayLength, formatMoney, searchBy } from "@waitron/shared";
import { html } from "lit";
import "@waitron/ui/src/components/wt-answer-row.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { countText, currentLocale, t } from "../i18n/t.js";
import { billName } from "../state/bill-state.js";

export async function openBills(api: TillApi, tables: TableState[], zones: FloorZone[]) {
  const [held, waiting] = await Promise.all([api.listWorkingOrders(), api.listCounterWaiting()]);
  const rows = [];
  for (const order of held) {
    if (!order.partyId || !order.tableLabel) continue;
    const table = tables.find((row) => row.party?.id === order.partyId);
    const guests = table?.party?.guestCount;
    rows.push({
      order,
      table,
      name: billName(order.tableLabel, order),
      place: guests ? countText(guests, "floor.job_guests", "floor.job_guest") : "",
    });
  }
  for (const order of waiting) {
    if (
      order.status !== "placed" ||
      order.collectedAt !== null ||
      order.fromCopy ||
      !order.label ||
      order.invoiceNumber ||
      order.serviceMode !== "ticket_then_pay"
    )
      continue;
    rows.push({
      order,
      table: undefined,
      name: order.label,
      place: zones.find((zone) => zone.id === order.zoneId)?.name ?? "",
    });
  }
  return rows.sort(
    (a, b) =>
      Date.parse(b.order.openedAt) - Date.parse(a.order.openedAt) ||
      b.order.orderNumber - a.order.orderNumber,
  );
}

export type OpenBills = Awaited<ReturnType<typeof openBills>>;

export type OpenBill = OpenBills[number];
export function billPicker(bills: OpenBills, query: string, choose: (bill: OpenBill) => void) {
  const rows = searchBy(query, bills, (bill) => bill.name);
  if (!rows.length)
    return emptyReadMessage(t(bills.length ? "find_page.none" : "floor.no_open_bills"));
  return rows.map((bill) => {
    const { order, name, place } = bill;
    const age = formatDayLength(
      Math.max(0, Math.floor((Date.now() - Date.parse(order.openedAt)) / 60000)),
    );
    return html`<wt-answer-row
      @click=${() => choose(bill)}
      .label=${name}
      .description=${[place, age].filter(Boolean).join(" · ")}
      .amount=${formatMoney(order.total, currentLocale())}
    ></wt-answer-row>`;
  });
}
